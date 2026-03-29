use data_encoding::BASE32_NOPAD;
use rand::random;
use thiserror::Error;

use crate::protocol;

const DNS_CLASS_IN: u16 = 1;
const DNS_TYPE_TXT: u16 = 16;
const DNS_TYPE_OPT: u16 = 41;

#[derive(Debug)]
pub struct ParsedDnsResponse {
    pub rcode: u8,
    pub txt_parts: Vec<Vec<u8>>,
}

#[derive(Debug, Error)]
pub enum DnsCodecError {
    #[allow(dead_code)]
    #[error("query name does not match configured domain")]
    DomainMismatch,
    #[error("dns packet is truncated")]
    Truncated,
    #[error("invalid dns name")]
    InvalidName,
}

pub fn encode_query_name(payload: &[u8], domain: &str) -> String {
    let encoded = BASE32_NOPAD.encode(payload).to_ascii_lowercase();
    let mut labels = encoded
        .as_bytes()
        .chunks(protocol::MAX_LABEL_LEN)
        .map(|chunk| std::str::from_utf8(chunk).unwrap_or_default().to_string())
        .collect::<Vec<_>>();
    labels.push(domain.trim_end_matches('.').to_string());
    labels.join(".")
}

#[cfg(test)]
pub fn decode_query_name(qname: &str, domain: &str) -> Result<Vec<u8>, DnsCodecError> {
    let qname = qname.trim_end_matches('.');
    let domain = domain.trim_end_matches('.');
    let expected_suffix = format!(".{domain}");

    if !qname.to_ascii_lowercase().ends_with(&expected_suffix.to_ascii_lowercase()) {
        return Err(DnsCodecError::DomainMismatch);
    }

    let encoded = qname[..qname.len() - expected_suffix.len()].replace('.', "");
    BASE32_NOPAD
        .decode(encoded.to_ascii_uppercase().as_bytes())
        .map_err(|_| DnsCodecError::InvalidName)
}

pub fn encode_poll_query_name(req_id: &[u8], chunk_idx: u8, domain: &str) -> String {
    let request_id = req_id
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    format!(
        "p{}{chunk_idx:02x}.{}",
        request_id,
        domain.trim_end_matches('.')
    )
}

fn encode_name(name: &str, output: &mut Vec<u8>) -> Result<(), DnsCodecError> {
    for label in name.trim_end_matches('.').split('.') {
        if label.is_empty() || label.len() > protocol::MAX_LABEL_LEN {
            return Err(DnsCodecError::InvalidName);
        }
        output.push(label.len() as u8);
        output.extend_from_slice(label.as_bytes());
    }
    output.push(0);
    Ok(())
}

pub fn build_dns_query(qname: &str) -> Result<Vec<u8>, DnsCodecError> {
    let mut packet = Vec::with_capacity(512);
    let id = random::<u16>();
    packet.extend_from_slice(&id.to_be_bytes());
    packet.extend_from_slice(&0x0100_u16.to_be_bytes());
    packet.extend_from_slice(&1_u16.to_be_bytes());
    packet.extend_from_slice(&0_u16.to_be_bytes());
    packet.extend_from_slice(&0_u16.to_be_bytes());
    packet.extend_from_slice(&1_u16.to_be_bytes());

    encode_name(qname, &mut packet)?;
    packet.extend_from_slice(&DNS_TYPE_TXT.to_be_bytes());
    packet.extend_from_slice(&DNS_CLASS_IN.to_be_bytes());

    packet.push(0);
    packet.extend_from_slice(&DNS_TYPE_OPT.to_be_bytes());
    packet.extend_from_slice(&4096_u16.to_be_bytes());
    packet.extend_from_slice(&0_u32.to_be_bytes());
    packet.extend_from_slice(&0_u16.to_be_bytes());
    Ok(packet)
}

fn skip_name(packet: &[u8], mut offset: usize) -> Result<usize, DnsCodecError> {
    loop {
        let length = *packet.get(offset).ok_or(DnsCodecError::Truncated)?;
        if length & 0b1100_0000 == 0b1100_0000 {
            packet.get(offset + 1).ok_or(DnsCodecError::Truncated)?;
            return Ok(offset + 2);
        }
        offset += 1;
        if length == 0 {
            return Ok(offset);
        }
        offset += usize::from(length);
        if offset > packet.len() {
            return Err(DnsCodecError::Truncated);
        }
    }
}

fn parse_txt_rdata(packet: &[u8], offset: usize, rdlen: usize) -> Result<Vec<u8>, DnsCodecError> {
    let end = offset + rdlen;
    if end > packet.len() {
        return Err(DnsCodecError::Truncated);
    }

    let mut cursor = offset;
    let mut output = Vec::with_capacity(rdlen);
    while cursor < end {
        let part_len = usize::from(*packet.get(cursor).ok_or(DnsCodecError::Truncated)?);
        cursor += 1;
        let next = cursor + part_len;
        if next > end {
            return Err(DnsCodecError::Truncated);
        }
        output.extend_from_slice(&packet[cursor..next]);
        cursor = next;
    }
    Ok(output)
}

fn parse_record(
    packet: &[u8],
    offset: usize,
    response: &mut ParsedDnsResponse,
) -> Result<usize, DnsCodecError> {
    let mut cursor = skip_name(packet, offset)?;
    let record_type = u16::from_be_bytes([
        *packet.get(cursor).ok_or(DnsCodecError::Truncated)?,
        *packet.get(cursor + 1).ok_or(DnsCodecError::Truncated)?,
    ]);
    cursor += 2;
    cursor += 2;
    cursor += 4;

    let rdlen = usize::from(u16::from_be_bytes([
        *packet.get(cursor).ok_or(DnsCodecError::Truncated)?,
        *packet.get(cursor + 1).ok_or(DnsCodecError::Truncated)?,
    ]));
    cursor += 2;

    if record_type == DNS_TYPE_TXT {
        response.txt_parts.push(parse_txt_rdata(packet, cursor, rdlen)?);
    }

    let next = cursor + rdlen;
    if next > packet.len() {
        return Err(DnsCodecError::Truncated);
    }

    Ok(next)
}

pub fn parse_dns_response(packet: &[u8]) -> Result<ParsedDnsResponse, DnsCodecError> {
    if packet.len() < 12 {
        return Err(DnsCodecError::Truncated);
    }

    let flags = u16::from_be_bytes([packet[2], packet[3]]);
    let qdcount = u16::from_be_bytes([packet[4], packet[5]]);
    let ancount = u16::from_be_bytes([packet[6], packet[7]]);
    let nscount = u16::from_be_bytes([packet[8], packet[9]]);
    let arcount = u16::from_be_bytes([packet[10], packet[11]]);

    let mut response = ParsedDnsResponse {
        rcode: (flags & 0x000f) as u8,
        txt_parts: Vec::new(),
    };

    let mut cursor = 12;
    for _ in 0..qdcount {
        cursor = skip_name(packet, cursor)?;
        cursor += 4;
        if cursor > packet.len() {
            return Err(DnsCodecError::Truncated);
        }
    }

    for _ in 0..ancount {
        cursor = parse_record(packet, cursor, &mut response)?;
    }
    for _ in 0..nscount {
        cursor = parse_record(packet, cursor, &mut response)?;
    }
    for _ in 0..arcount {
        cursor = parse_record(packet, cursor, &mut response)?;
    }

    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::{build_dns_query, decode_query_name, encode_query_name};

    #[test]
    fn query_name_round_trip() {
        let payload = b"abcdefg12345";
        let qname = encode_query_name(payload, "example.com");
        let decoded = decode_query_name(&qname, "example.com").expect("decode");
        assert_eq!(decoded, payload);
    }

    #[test]
    fn build_query_has_dns_header() {
        let wire = build_dns_query("a.example.com").expect("wire");
        assert!(wire.len() > 20);
        assert_eq!(u16::from_be_bytes([wire[4], wire[5]]), 1);
    }
}
