<!-- tags: tls, ssl -->
# TLS and SSL certificates in practice with OpenSSL

[Transport Layer Security](https://en.wikipedia.org/wiki/Transport_Layer_Security) (TLS) certificates and [OpenSSL](https://www.openssl.org/) command-line work combine three separate concerns: identity, trust, and possession of a private key. Most practical tasks reduce to identifying which file contains which object, how the chain is built, and which side must trust which CA (Certificate Authority). A CA is an issuer whose certificate is trusted to sign other certificates and establish that trust path. That issuer-and-trust model is the basis of a public key infrastructure (PKI).

## Quick mental model

| Part | Meaning | Practical rule |
| --- | --- | --- |
| private key | secret key owned by a server or client | never distribute it with the CA bundle alone |
| certificate | public document binding a subject to a public key | can be shared freely |
| CSR | certificate signing request | sent to a CA to request a signed certificate |
| CA (Certificate Authority) | issuer trusted to sign other certificates | trust the CA, not individual unknown leaf certificates |
| leaf certificate | end-entity certificate for one server or client | contains SAN names and cannot complete trust alone without the chain |
| chain | intermediate CA certificates between the leaf and a trusted root | servers usually send the leaf plus intermediates |
| root CA | trust anchor installed in the client trust store | often omitted from the server-sent chain |
| PEM | Base64 text container with `-----BEGIN ...-----` blocks | common format on Linux, Nginx, Apache, and Let’s Encrypt |
| DER | binary ASN.1 encoding of one object | common in Windows export flows and some APIs |
| PKCS#12 / PFX | bundle that can contain certs and private keys, usually password-protected | common for export, import, and transport between systems |

## How CSR, X.509, DER, and PEM fit together

These terms describe related but different layers.

- a **CSR** is a certificate signing request, usually in [PKCS#10](https://en.wikipedia.org/wiki/Certificate_signing_request) form
- an **X.509 certificate** is the signed certificate document that the CA issues
- **DER** is the binary ASN.1 encoding of one object such as a certificate, CSR, or key
- **PEM** is Base64 text armor around DER bytes, wrapped in `-----BEGIN ...-----` / `-----END ...-----` lines

The practical connection is:

```text
[private key] -> derives -> [public key]
[public key + subject/SAN + other requested fields] -> included in -> [CSR]
[CA validates the request and builds an X.509 certificate] -> signed with -> [CA private key]
[resulting certificate or CSR] -> encoded as -> [DER binary]
[DER binary] -> optionally wrapped as -> [PEM text]
```

A CSR and a certificate both contain a public key and identity-related fields, but they are different ASN.1 structures with different purposes. The CSR is signed by the requester's private key to prove possession of that key. The certificate is signed by the issuer's private key to bind the subject identity and public key into an X.509 certificate that others can verify.

## Example filenames used in this article

| Example file | Meaning |
| --- | --- |
| `demo-ca.crt` | demo CA certificate trusted for verification in the local examples |
| `demo-ca.key` | CA private key used to sign certificates |
| `server.key` | server private key |
| `server.csr` | server certificate signing request |
| `server.crt` | server leaf certificate |
| `client.key` | client private key |
| `client.csr` | client certificate signing request |
| `client.crt` | client certificate |
| `fullchain.pem` | server certificate followed by intermediate CA certificates |
| `bundle.pfx` / `client.p12` | PKCS#12 bundle containing certificate material and possibly a private key |

## Main concepts in one diagram

```mermaid
graph TD
    KP[key pair] --> PRIV[private key]
    KP --> PUB[public key]

    PRIV --> TLSP[used to prove key ownership in TLS]
    PRIV --> PASS[may be stored encrypted with a password]
    PUB --> CSR[CSR]
    PUB --> CERT[leaf certificate]
    PUB --> CCERT[client certificate]

    SUBJ[subject] --> CERT
    SAN[SAN: DNS or IP entries] --> CERT
    CERT --> DOMAIN[server DNS name or IP must match SAN]
    CSUBJ[client subject or SAN identity] --> CCERT
    CCERT --> MTLS[mTLS client identity checked by server policy]

    CAK[CA private key] --> SIGN[signs CSR or certificate]
    SIGN --> CERT
    SIGN --> CCERT
    CACERT[CA certificate] --> CHAIN[trust chain]
    CERT --> CHAIN
    CCERT --> CCHAIN[client trust chain]
    INTCA[intermediate CA certificate] --> CHAIN
    INTCA --> CCHAIN
    ROOTCA[root CA certificate in trust store] --> CHAIN
    CROOTCA[client CA trusted by server] --> CCHAIN

    CERT --> PEM[PEM / CRT / CER]
    PRIV --> KEYFILE[KEY / PEM]
    CERT --> PFX[PKCS#12 / PFX]
    CCERT --> PFX
    PRIV --> PFX
    INTCA --> PFX
    CERT --> FULLCHAIN[fullchain.pem]
    INTCA --> FULLCHAIN
```

## Trust flow in one view

The certificate path for a normal HTTPS server is:

```text
[root CA in client trust store] <- signs <- [intermediate CA] <- signs <- [server leaf certificate]
```

The TLS handshake proves two things at different layers:

1. the server presents a certificate chain whose issuer path leads to a CA trusted by the client
2. the server proves possession of the matching private key during the handshake

In TLS 1.3, the main handshake messages fit together like this:

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server

    C->>S: ClientHello
    Note over C,S: supported TLS versions, cipher suites, extensions, key share, SNI
    S->>C: ServerHello
    Note over C,S: selected version, cipher suite, and server key share
    S->>C: EncryptedExtensions
    S->>C: Certificate
    Note over C: client validates certificate chain, validity, SAN, and EKU
    S->>C: CertificateVerify
    Note over C: signature proves possession of the server private key
    S->>C: Finished
    C->>S: Finished
    Note over C,S: handshake complete, application data can now flow
```

The early part of the handshake is not fully encrypted. In normal TLS 1.3, the `ClientHello` and `ServerHello` are sent before application traffic encryption is active. That means items such as the target server name in [SNI](https://en.wikipedia.org/wiki/Server_Name_Indication), the supported protocol versions, cipher suites, and key-share metadata are visible on the network path. After `ServerHello`, TLS 1.3 derives handshake keys, so messages such as `EncryptedExtensions`, `Certificate`, `CertificateVerify`, and `Finished` are encrypted. Application data is encrypted only after the handshake completes. Without [ECH](https://datatracker.ietf.org/doc/html/draft-ietf-tls-esni), the server host name carried in SNI is not encrypted.

For [mutual TLS](https://en.wikipedia.org/wiki/Mutual_authentication#mTLS), the same pattern exists in both directions:

```text
[server trusts client CA] <- signs <- [client certificate]
[client trusts server CA] <- signs <- [server certificate]
```

### ECH and DNS-based server-name privacy

[ECH](https://datatracker.ietf.org/doc/html/rfc9849) (Encrypted ClientHello) hides the real server name by encrypting the inner ClientHello, including the actual SNI value. The server or fronting TLS endpoint still receives the real name and can route the connection correctly, but a passive observer on the path sees only the outer ClientHello.

In practice, ECH is usually combined with the domain's HTTPS or SVCB DNS records, which publish the `ECHConfigList` that the client needs. If that DNS lookup also uses an encrypted resolver path such as [DoH](https://en.wikipedia.org/wiki/DNS_over_HTTPS) or [DoT](https://en.wikipedia.org/wiki/DNS_over_TLS), both the DNS query name and the cleartext SNI leak are reduced. [DNSSEC](https://en.wikipedia.org/wiki/Domain_Name_System_Security_Extensions) authenticates DNS data but does not encrypt the query, so it does not hide the hostname by itself.

ECH does **not** hide the destination server IP address from the ISP or other network observer. The connection still goes to a visible IP address, so the network path can usually see the destination network, hosting provider, or CDN edge. ECH hides the hostname carried in the TLS handshake, not the routed IP layer destination.

With an OpenSSL build that supports ECH options, the basic check is:

```bash
openssl s_client -connect example.com:443 \
  -servername example.com \
  -ech_config_list BASE64_ECHCONFIGLIST
```

The `BASE64_ECHCONFIGLIST` value comes from the domain's HTTPS or SVCB DNS record. If the handshake succeeds with `-ech_config_list`, the server path accepted ECH for that configuration. If `openssl s_client -help` does not list `-ech_config_list` and related `-ech_*` flags, that OpenSSL build cannot test ECH directly.

When a client validates a server certificate, the practical checks are usually:

- the certificate is currently within its validity period
- the requested host name matches a [SAN](https://en.wikipedia.org/wiki/SubjectAltName) entry
- the certificate purpose allows server authentication
- the signature chain leads to a trusted CA


## Key pairs, signatures, and what is stored where

The trust flow above depends on an asymmetric key pair such as an [RSA](https://en.wikipedia.org/wiki/RSA_cryptosystem) or [elliptic-curve cryptography](https://en.wikipedia.org/wiki/Elliptic-curve_cryptography) (EC) key pair:

```text
[key pair] -> { private key, public key }
```

### Private key

The private key is secret material stored only by its owner, such as:

- a web server proving ownership of its server certificate
- a client proving ownership of its client certificate in mTLS
- a CA signing other certificates

Practical rule:

- store private keys in restricted files, secret stores, [hardware security module](https://en.wikipedia.org/wiki/Hardware_security_module) (HSM)-backed systems, or keystores
- do not send private keys to remote clients
- do not place private keys inside public CA bundle files

### Public key

The public key is the shareable half of the pair. It is usually distributed inside the certificate itself, where other systems can read it without needing the private key.

Practical rule:

- the certificate carries the public key
- clients receive the certificate during the TLS handshake
- sharing the public key does not reveal the private key

### What the private key is used for

During TLS, the server does not decrypt the entire traffic directly with the certificate file. Instead, it uses the private key during the handshake to prove possession of the certificate key pair and help establish shared session keys for the connection.

A CA uses its private key differently: it signs CSRs or certificates to produce a certificate that clients can later validate through the CA certificate.

### What the public key is used for

Clients use the public key from the certificate to validate handshake signatures and to bind the presented identity to that certificate. The client does not trust the public key by itself. It trusts the certificate only when the certificate signature chain leads to a trusted CA.

In a digital signature flow, the signer uses the private key to sign handshake data or a document digest. The verifier then uses the public key to check that signature. If the check succeeds, the verifier knows that the matching private key created the signature and that the signed data was not changed after signing.

```mermaid
graph LR
    DATA[data or handshake transcript] --> SIGN[sign with private key]
    PRIV[private key] --> SIGN
    SIGN --> SIG[signature]
    DATA --> VERIFY[verify with public key]
    SIG --> VERIFY
    PUB[public key] --> VERIFY
    VERIFY --> RESULT[signature valid or invalid]
```

### Relationship between a key, CSR, and certificate

Using the example files from this article, the server certificate flow is:

```text
[server.key] -> derives -> [public key]
[public key + subject/SAN data] -> included in -> [server.csr]
[demo CA signs server.csr with demo-ca.key] -> produces -> [server.crt]
```

That means:

1. `server.key` remains on the server and is used during the TLS handshake to prove possession of the server key pair
2. `server.csr` is the request sent to the issuer and contains the server public key plus requested identity fields such as subject and SAN
3. `demo-ca.key` is the CA private key that signs the request, and `demo-ca.crt` is the CA certificate that clients trust for verification in these examples
4. `server.crt` is the signed public server certificate deployed on the server and sent to clients during the TLS handshake
5. the client validates `server.crt` through the CA path, for example against `demo-ca.crt`, and also checks the host name against SAN entries

In the live handshake, the roles are:

- the server uses `server.key` locally and does not send it to the client
- the server sends `server.crt` and usually any required intermediate CA certificates
- the client uses its trust store or `demo-ca.crt` in the local example to verify the certificate chain
- if verification succeeds, the client uses the public key from `server.crt` to validate the server handshake signature

### Where files are usually stored

| Object | Normal storage location | Sample file name |
| --- | --- | --- |
| server private key | server filesystem, keystore, secret store, or HSM-backed key service | `server.key` |
| server certificate | server filesystem and sent to clients during TLS | `server.crt` |
| intermediate CA certificates | server chain file and client trust path building | `fullchain.pem` |
| root CA certificate | client or operating system trust store | `demo-ca.crt` |
| CA private key | tightly controlled CA system, not application servers | `demo-ca.key` |

This separation is the core model behind HTTPS, internal CA-signed certificates, and mutual TLS.

## Certificate contents

A certificate is an [X.509](https://en.wikipedia.org/wiki/X.509) document. The fields that matter most in practical work are:

- **subject**: identity fields carried by the certificate; this is the named identity placed into the certificate
- **issuer**: CA that signed the certificate
- **validity**: `Not Before` and `Not After`
- **subject alternative name (SAN)**: DNS names, IP addresses, or URIs covered by the certificate
- **public key**: the public half of the key pair
- **key usage / extended key usage (EKU)**: allowed purposes such as `serverAuth` or `clientAuth`
- **basic constraints**: whether the certificate is a CA certificate

The certificate identity is built from the subject together with the SAN extension. In current TLS hostname validation, SAN is the field used for DNS names and IP addresses, while the subject still carries the formal distinguished name of the certificate.

Inspect a certificate:

```bash
openssl x509 -in server.crt -text -noout
```

Inspect only the subject, issuer, dates, and SAN entries:

```bash
openssl x509 -in server.crt -noout \
  -subject -issuer -dates -ext subjectAltName
```

## File types and extensions

File extensions are conventions, not guarantees. The content decides the real type.

The common relationships between the main certificate file forms are:

```mermaid
graph TD
    CERT[X.509 certificate<br/>example: server.crt, client.crt, demo-ca.crt]
    CSR[certificate signing request<br/>example: server.csr, client.csr]
    KEY[private key<br/>example: server.key, client.key, demo-ca.key]
    CRL[certificate revocation list]

    CERT --> DERCERT[DER binary<br/>example: cert.der]
    CERT --> PEMCERT[PEM text<br/>example: server.crt]
    CSR --> DERCSR[DER binary<br/>example: server.csr.der]
    CSR --> PEMCSR[PEM text<br/>example: server.csr]
    KEY --> DERKEY[DER binary<br/>example: server.key.der]
    KEY --> PEMKEY[PEM text<br/>example: server.key]
    CRL --> DERCRL[DER binary]
    CRL --> PEMCRL[PEM text]

    PEMCERT --> P12[PKCS#12 / PFX bundle<br/>example: bundle.pfx, client.p12]
    PEMKEY --> P12
    CERT --> P7B[PKCS#7 / P7B bundle]
```

### PEM

[PEM](https://en.wikipedia.org/wiki/Privacy-Enhanced_Mail) is a text wrapper format. In practice, it usually contains Base64 text that represents the DER bytes of one ASN.1 object, surrounded by delimiter lines such as:

```text
-----BEGIN CERTIFICATE-----
...
-----END CERTIFICATE-----
```

So PEM is not a different certificate or key object by itself. It is usually the text-armored form of the same certificate, CSR, CRL, or key material that could also be stored as raw DER binary. A PEM file may also contain multiple PEM blocks one after another, such as a certificate chain.

Common PEM block types:

- `CERTIFICATE`
- `PRIVATE KEY`
- `RSA PRIVATE KEY`
- `EC PRIVATE KEY`
- `ENCRYPTED PRIVATE KEY`
- `CERTIFICATE REQUEST`
- `X509 CRL`

Typical extensions:

- `.pem`
- `.crt`
- `.cer`
- `.key`
- `.csr`

Inspect whether a file is PEM text:

```bash
head -n 5 file.pem
```

### DER

[DER](https://en.wikipedia.org/wiki/X.690#DER_encoding) is the binary [ASN.1](https://en.wikipedia.org/wiki/ASN.1) encoding of one object. It is commonly the underlying binary form that PEM wraps as Base64 text.

That means the same certificate can often exist in two container forms:

- **DER**: raw binary bytes
- **PEM**: Base64 text representation of those bytes with `BEGIN` and `END` markers

A `.cer`, `.crt`, or `.der` file may contain DER rather than PEM. Unlike PEM, a DER file usually holds a single binary object and is not human-readable in a text editor.

Read a DER certificate:

```bash
openssl x509 -in cert.der -inform DER -text -noout
```

### PKCS#12 / PFX

[PKCS#12](https://en.wikipedia.org/wiki/PKCS_12) is a bundle format that may contain:

- a leaf certificate
- intermediate CA certificates
- a private key
- optional friendly names

Extensions `.p12` and `.pfx` commonly refer to the same format.

Inspect a PFX bundle:

```bash
openssl pkcs12 -in bundle.pfx -info -noout
```

### PKCS#7 / P7B

[PKCS#7](https://en.wikipedia.org/wiki/Cryptographic_Message_Syntax) files usually hold certificates and chains, but not private keys.

Common extensions:

- `.p7b`
- `.p7c`

Inspect a PKCS#7 bundle:

```bash
openssl pkcs7 -in chain.p7b -print_certs -text -noout
```

### JKS and other keystore formats

[Java KeyStore](https://en.wikipedia.org/wiki/Java_KeyStore) files such as JKS are not OpenSSL-native formats. Conversion paths usually involve [`keytool`](https://docs.oracle.com/en/java/javase/21/docs/specs/man/keytool.html) and PKCS#12 as the bridge format.

## Mapping extensions to content

| Extension | Common content | Notes | Sample file name |
| --- | --- | --- | --- |
| `.key` | private key | PEM text in many Linux deployments | `server.key`, `client.key`, `demo-ca.key` |
| `.crt` / `.cer` | certificate | PEM or DER | `server.crt`, `client.crt`, `demo-ca.crt` |
| `.pem` | any PEM object | extension does not reveal the contained object | `fullchain.pem` |
| `.csr` | certificate signing request | PEM or DER | `server.csr`, `client.csr` |
| `.p12` / `.pfx` | PKCS#12 bundle | often password-protected | `client.p12`, `bundle.pfx` |
| `.p7b` / `.p7c` | PKCS#7 certificate bundle | no private key in the normal case | `chain.p7b` |

## Keys, passwords, and encryption at rest

Private keys can be stored either unencrypted or encrypted with a passphrase. The certificate itself is public material and does not need a password.

### Inspect a private key

Generic PKCS#8 private key:

```bash
openssl pkey -in server.key -text -noout
```

RSA-specific view:

```bash
openssl rsa -in server.key -check -noout
```

EC-specific view:

```bash
openssl ec -in server.key -check -noout
```

### Password-protected private keys

If a key file is encrypted, OpenSSL prompts for the passphrase unless a passphrase source is provided.

Create an encrypted RSA private key:

```bash
openssl genrsa -aes256 -out server-encrypted.key 4096
```

Create an unencrypted RSA private key:

```bash
openssl genrsa -out server.key 4096
```

Remove the passphrase from an existing key:

```bash
openssl pkey -in server-encrypted.key -out server.key
```

Add encryption to an existing unencrypted key:

```bash
openssl pkey -in server.key -aes256 -out server-encrypted.key
```

### Operational implications

- web servers started non-interactively often expect an unencrypted private key on disk
- exported transport bundles such as PFX files commonly use a password
- encrypted keys at rest and unencrypted runtime deployment keys are separate operational choices

## Verifying that a certificate matches a private key

In the examples below:

- `server.crt` is the server certificate file containing the public certificate
- `server.key` is the matching server private key file

Compare the public keys derived from both objects:

```bash
openssl x509 -in server.crt -pubkey -noout > cert.pubkey.pem
openssl pkey -in server.key -pubout > key.pubkey.pem
diff cert.pubkey.pem key.pubkey.pem
```

A compact hash comparison:

```bash
openssl x509 -in server.crt -pubkey -noout \
  | openssl pkey -pubin -outform DER \
  | openssl sha256

openssl pkey -in server.key -pubout -outform DER \
  | openssl sha256
```

## Certificate signing requests

A CSR contains the requested subject and SAN values together with the public key. It is signed by the private key belonging to the requester, not by the CA.

### `-subj` format

The `-subj` argument is an inline [distinguished name](https://en.wikipedia.org/wiki/Distinguished_Name) string, derived from the X.500 directory naming model used by X.509 certificates.

Example:

```text
/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=app.example.test
```

Main parts used most often:

| Part | Meaning | Typical use |
| --- | --- | --- |
| `C` | country | two-letter country code |
| `ST` | state or province | region or state name |
| `L` | locality | city or locality |
| `O` | organization | company or organization name |
| `OU` | organizational unit | team, department, or sub-unit |
| `CN` | common name | legacy subject name field; modern identity matching usually uses SAN entries instead, such as `SAN: DNS:app.example.test`, `SAN: IP:127.0.0.1`, `SAN: URI:spiffe://...`, or `SAN: email:user@example.com` |

For modern TLS server validation, the non-legacy replacement for `CN` is usually the [SAN](https://en.wikipedia.org/wiki/SubjectAltName) extension: `DNS` entries for host names and `IP` entries for literal IP connections. For client or workload identity, applications may use other SAN types such as `URI` or `email`.

What is required depends on the issuer policy and the target use:

- for self-signed local lab certificates, only `CN` is often enough syntactically
- for CA-issued public certificates, the CA may require a fuller subject
- for current TLS hostname matching, SAN entries matter more than `CN`
- `OU`, `L`, `ST`, and sometimes even `O` can be optional in local or internal use

The shortest practical subject in many local examples is:

```text
/CN=localhost
```

The minimal SAN equivalent for modern hostname validation is:

```text
SAN: DNS:localhost
```

When SAN values are also needed, `-subj` sets the subject and a config file or `-addext` adds the SAN extension.

## DNS names, SAN, and what must match

For HTTPS and other TLS connections, the **client side** connects to a host name or IP address and checks whether that exact value is covered by the **server leaf certificate**. This is the name-matching step of certificate validation.

In a normal one-way TLS connection, this DNS or IP name check is done by the **client**, not by the server. The server presents its certificate, and the client verifies that the certificate identity matches the destination it intended to reach.

The matching rules in practice are:

- if the client connects to a [DNS](https://en.wikipedia.org/wiki/Domain_Name_System) name such as `app.example.test`, that DNS name must appear in a SAN entry of type `DNS`
- if the client connects to an IP address such as `127.0.0.1`, that IP address must appear in a SAN entry of type `IP`
- the certificate name check is about the destination host name or IP address, not the TCP port number
- the certificate chain can be valid and trusted, but the connection still fails if the requested host name or IP does not match the SAN

This DNS or IP matching applies to the **server leaf certificate** presented to the client. The CA certificate does not need to contain the server DNS name. The CA is validated as the issuer in the trust chain, while the leaf certificate is validated as the service identity.

Examples:

| Client connects to | Certificate must contain |
| --- | --- |
| `https://localhost` | `SAN: DNS:localhost` |
| `https://app.example.test` | `SAN: DNS:app.example.test` |
| `https://127.0.0.1` | `SAN: IP:127.0.0.1` |

So `https://app.example.test:443`, `https://app.example.test:8443`, and `https://app.example.test:9443` all use the same certificate name match: `SAN: DNS:app.example.test`. The port can change, but the certificate identity check still uses the host name or IP only.

With [`curl`](https://curl.se/), that client-side check can be bypassed with `-k` or `--insecure`:

```bash
curl -k https://127.0.0.1/
```

In that case, `curl` still makes the TLS connection, but it does not fail the request for certificate trust or hostname mismatch. If the goal is only to connect to a specific IP while keeping normal hostname validation, `--resolve` keeps the original host name and SNI instead of disabling verification.

The `CN` field and SAN are related but not interchangeable in current TLS validation:

- `CN=localhost` in the subject describes the certificate subject name
- `SAN: DNS:localhost` is the entry clients actually use for hostname matching in current TLS stacks
- `CN=localhost` alone is not sufficient in many current clients if the SAN extension is missing
- in practice, `CN` is usually set to the main DNS name as well, so `CN` and the primary SAN DNS entry commonly match
- when they differ, modern TLS clients still validate against SAN first, not `CN`

That is why local examples commonly use both:

```text
subject: /CN=localhost
SAN: DNS:localhost, IP:127.0.0.1
```

The same rule applies to real host names:

- if [Nginx](https://nginx.org/) serves `https://example.com`, the certificate SAN must contain `DNS:example.com`
- if a certificate is issued for `api.example.com`, a client connecting to `example.com` still sees a hostname mismatch
- if a local `/etc/hosts` or hosts-file entry maps `app.example.test` to `127.0.0.1`, the certificate still needs `SAN: DNS:app.example.test` because the client validates the name it used, not the final IP alone

### What changes in mutual TLS

For [mutual TLS](https://en.wikipedia.org/wiki/Mutual_authentication#mTLS), the **client still checks the server certificate** the same way as above, because the client connects to the server by host name or IP.

The client certificate is different:

- the **server side** usually does not validate the client certificate against a DNS name or IP address from the connection
- the server mainly checks that the client certificate chains to a trusted client CA and that the certificate is allowed for client authentication
- the client identity is commonly taken from the certificate subject, SAN, or another mapped field defined by the application or gateway policy

So the name or IP matching rules above are normally:

- **client checks server certificate**: yes, against the destination DNS name or IP it used
- **server checks client certificate**: usually not against connection DNS or IP; it checks issuer trust, client-auth usage, and application identity fields instead

That means the client certificate often uses an identity such as:

- `CN=demo-client`
- `SAN: URI:spiffe://team/service-a`
- `SAN: DNS:client1.internal.example`
- `SAN: email:user@example.com`

#### SPIFFE

[SPIFFE](https://spiffe.io/) (Secure Production Identity Framework for Everyone) is a workload identity framework often used together with mTLS in service-to-service communication.

In practice, SPIFFE standardizes the identity format carried in the client or server certificate as a URI in SAN:

- `SAN: URI:spiffe://example.org/ns/payments/sa/api`

That URI value itself is the **SPIFFE-specific identity string**. In certificate terms, SPIFFE does not use a separate custom certificate field. It uses the normal `subjectAltName` extension with a URI entry whose value starts with `spiffe://`.

That URI is a **SPIFFE ID**. The first part identifies the trust domain, such as `example.org`, and the remaining path identifies the workload inside that domain.

Example in certificate-style form:

```text
X509v3 Subject Alternative Name:
    URI:spiffe://example.org/ns/shop/sa/checkout
```

Example in an OpenSSL-style configuration:

```ini
subjectAltName = URI:spiffe://example.org/ns/shop/sa/checkout
```

The identity document used with SPIFFE is called an **SVID** (SPIFFE Verifiable Identity Document). An SVID is the credential that carries the SPIFFE ID. SPIFFE defines multiple SVID formats, including **X.509-SVID** and **JWT-SVID**.

For mTLS, the usual form is an **X.509-SVID**. In that case, the SVID is an ordinary X.509 certificate, typically together with its chain, and the SPIFFE ID is carried in the certificate's SAN URI entry. The certificate is still an X.509 certificate in the normal PKI sense. SPIFFE adds rules about how the workload identity is represented and validated.

A control plane or identity issuer attests the workload, issues a short-lived X.509 certificate containing the SPIFFE ID, and the workload presents that certificate during mTLS.

Example flow:

1. service `checkout` starts and proves its platform identity to the SPIFFE issuer
2. the issuer returns a certificate with `SAN: URI:spiffe://example.org/ns/shop/sa/checkout`
3. `checkout` calls `payments` over mTLS and presents that certificate
4. `payments` validates the chain and reads the SPIFFE ID from SAN URI
5. authorization policy matches the caller identity, for example allowing `spiffe://example.org/ns/shop/sa/checkout`

In that model, the connection still uses mTLS, but the application identity is taken from the SPIFFE URI rather than from a DNS name in the client certificate.

Which field matters depends on the server or application:

- some systems accept any certificate signed by the trusted client CA
- some map the client identity from the subject `CN`
- some require a SAN URI, SAN DNS name, or another specific attribute

So for mTLS:

1. the **server certificate** must match the server DNS name or IP that the client used
2. the **client certificate** usually needs `extendedKeyUsage=clientAuth`
3. the **client certificate** identity format must match whatever the server-side application expects, not the client machine IP by default

The next commands return to the general OpenSSL certificate flow for a normal server certificate. They are not a SPIFFE-specific example. In SPIFFE-based systems, the SVID is typically issued by the SPIFFE control plane rather than created manually as an ad hoc CSR in the application.

This minimal CSR example shows the basic `openssl req` flow without SAN configuration first. The next subsection then extends the same flow with explicit SAN entries for DNS names and IP addresses.

Generate a key and CSR for a regular server certificate:

```bash
openssl req -new -newkey rsa:2048 -nodes \
  -keyout server.key \
  -out server.csr \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=app.example.test"
```

Inspect a CSR:

```bash
openssl req -in server.csr -text -noout
```

### CSR with SAN values

Modern TLS name validation uses [SAN](https://en.wikipedia.org/wiki/SubjectAltName) rather than the legacy common name field. The CSR therefore needs SAN entries.

This example requests one certificate that covers multiple names at once:

- `app.example.test`
- `api.example.test`
- `127.0.0.1`

That means one signed certificate can be valid for both DNS names and that IP address, as long as all of them appear in SAN.

Create a minimal OpenSSL config:

```bash
cat > server-san.cnf <<'EOF'
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
req_extensions = req_ext

[dn]
C = FI
ST = Uusimaa
L = Helsinki
O = Example
CN = app.example.test

[req_ext]
subjectAltName = @alt_names

[alt_names]
DNS.1 = app.example.test
DNS.2 = api.example.test
IP.1 = 127.0.0.1
EOF
```

Generate the key and CSR from that config:

```bash
openssl req -new -nodes \
  -newkey rsa:2048 \
  -keyout server.key \
  -out server.csr \
  -config server-san.cnf
```

Check the SAN entries in the CSR:

```bash
openssl req -in server.csr -noout -text | grep -A1 "Subject Alternative Name"
```

## Wildcard certificates

A wildcard certificate covers multiple subdomains under one label level. The common form is:

```text
*.example.com
```

This matches names such as:

- `api.example.com`
- `www.example.com`
- `app.example.com`

It does not match:

- `example.com`
- `a.b.example.com`

That means wildcard coverage usually needs both the base domain and the wildcard when both are required:

```text
DNS:example.com
DNS:*.example.com
```

### CSR example for a wildcard certificate

Create an OpenSSL config for a base domain plus a wildcard:

```bash
cat > wildcard.cnf <<'EOF'
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
req_extensions = req_ext

[dn]
C = FI
ST = Uusimaa
L = Helsinki
O = Example
CN = example.com

[req_ext]
subjectAltName = @alt_names

[alt_names]
DNS.1 = example.com
DNS.2 = *.example.com
EOF
```

Generate the key and CSR:

```bash
openssl req -new -nodes \
  -newkey rsa:2048 \
  -keyout wildcard.key \
  -out wildcard.csr \
  -config wildcard.cnf
```

Inspect the SAN values:

```bash
openssl req -in wildcard.csr -noout -text | grep -A1 "Subject Alternative Name"
```

### ACME wildcard note

For [Let’s Encrypt](https://letsencrypt.org/) and ACME issuance, wildcard certificates normally require the `dns-01` challenge. `http-01` does not cover wildcard issuance.

## Self-signed certificates

A self-signed certificate is signed by its own private key. This produces a working certificate object, but clients trust it only after the certificate or its issuing CA is added to the trust store.

Create a self-signed leaf certificate:

```bash
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout selfsigned.key \
  -out selfsigned.crt \
  -days 365 \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -addext "extendedKeyUsage=serverAuth"
```

Inspect it:

```bash
openssl x509 -in selfsigned.crt -noout -subject -issuer -dates
```

For a self-signed leaf, subject and issuer are the same certificate identity.

## Creating a local CA and signing certificates

A private CA changes the trust model from "trust this exact server certificate" to "trust certificates signed by this CA". That is the normal pattern for internal PKI and mTLS labs.

### Step 1: create a CA key and certificate

Generate the CA private key:

```bash
openssl genrsa -out demo-ca.key 4096
```

Generate a self-signed CA certificate:

```bash
openssl req -x509 -new -key demo-ca.key \
  -sha256 -days 3650 \
  -out demo-ca.crt \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Demo CA/CN=Demo Root CA" \
  -addext "basicConstraints=critical,CA:true,pathlen:1" \
  -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -addext "subjectKeyIdentifier=hash"
```

Inspect the CA constraints:

```bash
openssl x509 -in demo-ca.crt -noout -text | grep -A3 "Basic Constraints"
```

### Step 2: create a server CSR

```bash
cat > server-cert.cnf <<'EOF'
[req]
prompt = no
default_bits = 2048
default_md = sha256
distinguished_name = dn
req_extensions = req_ext

[dn]
C = FI
ST = Uusimaa
L = Helsinki
O = Example
CN = localhost

[req_ext]
subjectAltName = @alt_names

[alt_names]
DNS.1 = localhost
IP.1 = 127.0.0.1
EOF
```

```bash
openssl req -new -nodes \
  -newkey rsa:2048 \
  -keyout server.key \
  -out server.csr \
  -config server-cert.cnf
```

### Step 3: sign the server certificate with the CA

The extensions file controls X.509 fields that should be written into the final signed certificate, especially fields that are not reliably taken from the CSR alone during this signing step. In practice, it is used to define that this certificate is a leaf certificate, what key usages it has, and which SAN values must appear in the final certificate.

Create an extensions file for the signed certificate:

```bash
cat > server-ext.cnf <<'EOF'
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,IP:127.0.0.1
authorityKeyIdentifier=keyid,issuer
subjectKeyIdentifier=hash
EOF
```

Sign the CSR:

```bash
openssl x509 -req \
  -in server.csr \
  -CA demo-ca.crt \
  -CAkey demo-ca.key \
  -CAcreateserial \
  -out server.crt \
  -days 825 \
  -sha256 \
  -extfile server-ext.cnf
```

Verify the result:

```bash
openssl verify -CAfile demo-ca.crt server.crt
```

### Step 4: sign a client certificate from the same CA

Create a client CSR:

```bash
openssl req -new -nodes \
  -newkey rsa:2048 \
  -keyout client.key \
  -out client.csr \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=demo-client"
```

Create client extensions:

```bash
cat > client-ext.cnf <<'EOF'
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=clientAuth
authorityKeyIdentifier=keyid,issuer
subjectKeyIdentifier=hash
EOF
```

Sign the client certificate:

```bash
openssl x509 -req \
  -in client.csr \
  -CA demo-ca.crt \
  -CAkey demo-ca.key \
  -CAcreateserial \
  -out client.crt \
  -days 825 \
  -sha256 \
  -extfile client-ext.cnf
```

Verify it:

```bash
openssl verify -CAfile demo-ca.crt client.crt
```

## Certificate chains

In production chains, a leaf certificate is often signed by an intermediate CA, and the intermediate is signed by a root CA. The root is usually already present in the client trust store.

Practical storage and transmission roles are:

| Certificate type | Typical location | Sent by server during TLS |
| --- | --- | --- |
| leaf certificate | server certificate file | yes |
| intermediate CA | server chain file or full chain file | yes |
| root CA | client or OS trust store | usually no |

### Root CA vs intermediate CA

The two CA levels have different roles:

- the **root CA** is the long-term trust anchor installed in client trust stores
- the **intermediate CA** is the operational issuer that signs leaf certificates

This separation limits direct use of the root private key. Clients trust the root, then build the validation path through the intermediate to the leaf certificate.

### What the server sends

A typical server sends:

- the leaf certificate
- one or more intermediate CA certificates

The root CA is commonly omitted from the TLS handshake chain.

### Chain file order

When a single PEM file contains multiple certificates, the practical order is:

1. leaf certificate
2. intermediate CA certificate nearest to the leaf
3. higher intermediate CA certificates

Root CA inclusion depends on the software, but many deployments omit it.

### Verify a chain

Leaf plus CA bundle:

```bash
openssl verify -CAfile ca-bundle.pem server.crt
```

Separate trust anchor and untrusted intermediate bundle:

```bash
openssl verify \
  -CAfile root-ca.crt \
  -untrusted intermediate-chain.pem \
  server.crt
```

### Read the live chain from a server

```bash
openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null
```

Here `-servername example.com` sends the [SNI](https://en.wikipedia.org/wiki/Server_Name_Indication) name during the TLS handshake. This matters when one server hosts multiple TLS sites and selects the certificate based on the requested DNS name.

A file-based verification flow looks like this:

```bash
openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null 2>/dev/null \
  | awk '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/ { print }' \
  > live-chain.pem

awk '
BEGIN { cert = 0 }
/-----BEGIN CERTIFICATE-----/ { cert++; file = (cert == 1 ? "leaf.pem" : "intermediate-chain.pem") }
{ print >> file }
/-----END CERTIFICATE-----/ { close(file) }
' live-chain.pem

openssl verify -CAfile root-ca.crt leaf.pem

openssl verify \
  -CAfile root-ca.crt \
  -untrusted intermediate-chain.pem \
  leaf.pem
```

This sequence saves the presented certificates as PEM, writes the first certificate into `leaf.pem`, verifies that leaf against the local trust anchor in `root-ca.crt`, and includes the remaining presented certificates with `-untrusted` when path building uses them.

Show verification details:

```bash
openssl s_client -connect example.com:443 -servername example.com \
  -verify_return_error -brief </dev/null
```

## Common conversions

Conversion work becomes simpler when the target object is identified first:

- use `openssl x509` for certificates
- use `openssl pkey`, `openssl rsa`, or `openssl ec` for private keys
- use `openssl req` for CSRs
- use `openssl pkcs12` for PFX and P12 bundles
- use `openssl pkcs7` for P7B and P7C bundles

The main conversion directions in this article are:

```mermaid
graph TD
    CERTPEM[certificate PEM<br/>server.crt or cert.pem]
    CERTDER[certificate DER<br/>cert.der or cert.cer]
    KEYPEM[private key PEM<br/>server.key]
    KEYDER[private key DER<br/>server.key.der]
    CSRPEM[CSR PEM<br/>server.csr]
    CSRDER[CSR DER<br/>server.csr.der]
    P7B[PKCS#7 bundle<br/>chain.p7b]
    CHAINPEM[PEM chain<br/>chain.pem or fullchain.pem]
    P12[PKCS#12 / PFX<br/>client.p12 or bundle.pfx]
    SERVERPEM[combined PEM<br/>server.pem]
    CLIENTPEM[combined PEM<br/>client.pem]

    CERTPEM <--> CERTDER
    KEYPEM <--> KEYDER
    CSRPEM <--> CSRDER
    P7B --> CHAINPEM
    CERTPEM --> CHAINPEM
    KEYPEM --> SERVERPEM
    CERTPEM --> SERVERPEM
    KEYPEM --> CLIENTPEM
    CERTPEM --> CLIENTPEM
    CERTPEM --> P12
    KEYPEM --> P12
    CHAINPEM --> P12
```

### Certificate conversion: PEM and DER

PEM certificate to DER:

```bash
openssl x509 -in cert.pem -outform DER -out cert.der
```

DER certificate to PEM:

```bash
openssl x509 -in cert.der -inform DER -out cert.pem
```

PEM certificate to a `.cer` file in DER form:

```bash
openssl x509 -in cert.pem -outform DER -out cert.cer
```

DER `.cer` file back to PEM:

```bash
openssl x509 -in cert.cer -inform DER -out cert.pem
```

### Private key conversion

The private key format may be [PKCS#1](https://en.wikipedia.org/wiki/PKCS_1), [SEC 1](https://www.secg.org/sec1-v2.pdf), or [PKCS#8](https://en.wikipedia.org/wiki/PKCS_8), and may be PEM or DER encoded. In practice, PKCS#1 is commonly seen for RSA keys, SEC 1 for EC keys, and PKCS#8 as a generic private-key container.

Unencrypted PEM private key to DER:

```bash
openssl pkey -in server.key -outform DER -out server.key.der
```

DER private key back to PEM:

```bash
openssl pkey -in server.key.der -inform DER -out server.key.pem
```

Convert an old-style RSA key to generic PKCS#8 PEM:

```bash
openssl pkcs8 -topk8 -inform PEM -outform PEM \
  -in rsa.key -out server-pkcs8.key -nocrypt
```

Convert an RSA key to encrypted PKCS#8 PEM:

```bash
openssl pkcs8 -topk8 -inform PEM -outform PEM \
  -in rsa.key -out server-pkcs8-encrypted.key \
  -v2 aes-256-cbc
```

Convert an EC key to PEM:

```bash
openssl ec -in ec.key.der -inform DER -out ec.key.pem
```

### CSR conversion

PEM CSR to DER:

```bash
openssl req -in server.csr -outform DER -out server.csr.der
```

DER CSR to PEM:

```bash
openssl req -in server.csr.der -inform DER -out server.csr.pem
```

### PKCS#7 and PEM chain conversion

PKCS#7 bundle to PEM certificates:

```bash
openssl pkcs7 -print_certs -in chain.p7b -out chain.pem
```

DER-encoded PKCS#7 bundle to PEM:

```bash
openssl pkcs7 -inform DER -print_certs -in chain.p7b -out chain.pem
```

Build a PEM chain file from separate certificates:

```bash
cat server.crt intermediate1.crt intermediate2.crt > fullchain.pem
```

### Combining PEM files with `cat`

PEM objects are text blocks, so multiple objects can be combined into one file by concatenating them. This is common when software expects one file containing both a certificate and a private key, or one file containing a complete certificate chain.

Build a server PEM containing the private key and leaf certificate:

```bash
cat server.key server.crt > server.pem
```

Build a client PEM containing the private key and client certificate:

```bash
cat client.key client.crt > client.pem
```

Build a full chain file for web server use:

```bash
cat server.crt intermediate1.crt intermediate2.crt > fullchain.pem
```

Build one CA bundle from several CA certificates:

```bash
cat root-ca.crt intermediate1.crt intermediate2.crt > ca-bundle.pem
```

The object order matters:

1. for `server.pem` or `client.pem`, place the private key first and the certificate after it
2. for `fullchain.pem`, place the leaf certificate first and then the intermediate CA certificates
3. for a CA bundle, place the CA certificates in issuer order when a specific tool expects a chain sequence

Inspect the combined file afterward:

```bash
grep '^-----BEGIN ' server.pem
```

Split a PEM bundle into readable blocks:

```bash
awk '
/-----BEGIN CERTIFICATE-----/ {n++}
{print > ("cert-" n ".pem")}
' fullchain.pem
```

### PEM certificate and key to PFX

Create a PFX bundle from a PEM leaf certificate, private key, and chain:

```bash
openssl pkcs12 -export \
  -out bundle.pfx \
  -inkey server.key \
  -in server.crt \
  -certfile intermediate-chain.pem
```

Add a friendly name:

```bash
openssl pkcs12 -export \
  -out bundle.pfx \
  -inkey server.key \
  -in server.crt \
  -certfile intermediate-chain.pem \
  -name "example-server"
```

Create a PFX without a chain:

```bash
openssl pkcs12 -export \
  -out leaf-only.pfx \
  -inkey server.key \
  -in server.crt
```

### Extract content from PFX

Extract the leaf certificate only:

```bash
openssl pkcs12 -in bundle.pfx -clcerts -nokeys -out server.crt
```

Extract all certificates without private keys:

```bash
openssl pkcs12 -in bundle.pfx -nokeys -out all-certs.pem
```

Extract the private key with encrypted PEM output:

```bash
openssl pkcs12 -in bundle.pfx -nocerts -out server-encrypted.key
```

Extract the private key with unencrypted PEM output:

```bash
openssl pkcs12 -in bundle.pfx -nocerts -nodes -out server.key
```

Extract only the CA certificates:

```bash
openssl pkcs12 -in bundle.pfx -cacerts -nokeys -out ca-chain.pem
```

Extract everything into one PEM file:

```bash
openssl pkcs12 -in bundle.pfx -nodes -out extracted-all.pem
```

### PEM to separate key, cert, and chain files

Some exports produce one PEM file with multiple object blocks. The practical next step is usually to split it into server certificate, CA chain, and private key sections.

Inspect the block types first:

```bash
grep '^-----BEGIN ' extracted-all.pem
```

Extract certificate blocks only:

```bash
awk '
/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/ {print}
' extracted-all.pem > certs-only.pem
```

Extract private key blocks only:

```bash
awk '
/-----BEGIN .*PRIVATE KEY-----/,/-----END .*PRIVATE KEY-----/ {print}
' extracted-all.pem > keys-only.pem
```

### Typical conversion targets

| Source | Target | Example command |
| --- | --- | --- |
| PEM cert | DER cert | `openssl x509 -in cert.pem -outform DER -out cert.der` |
| DER cert | PEM cert | `openssl x509 -in cert.der -inform DER -out cert.pem` |
| PEM key | DER key | `openssl pkey -in server.key -outform DER -out server.key.der` |
| DER key | PEM key | `openssl pkey -in server.key.der -inform DER -out server.key.pem` |
| PEM cert + key | PFX | `openssl pkcs12 -export -out bundle.pfx -inkey server.key -in server.crt` |
| PFX | PEM cert | `openssl pkcs12 -in bundle.pfx -clcerts -nokeys -out server.crt` |
| PFX | PEM key | `openssl pkcs12 -in bundle.pfx -nocerts -nodes -out server.key` |
| P7B | PEM chain | `openssl pkcs7 -print_certs -in chain.p7b -out chain.pem` |
| PEM CSR | DER CSR | `openssl req -in server.csr -outform DER -out server.csr.der` |
| DER CSR | PEM CSR | `openssl req -in server.csr.der -inform DER -out server.csr.pem` |

### Practical notes on conversion

- conversion changes the container or encoding, not the certificate identity itself
- PEM text files can contain multiple objects; DER files typically contain one
- PKCS#12 is the common transport format when a private key must move together with the certificate
- certificate bundles such as P7B normally carry no private key
- many Linux web servers expect PEM files, while Windows import and export flows often use PFX

## JWT signing with keys and certificates

[JWT](https://www.rfc-editor.org/rfc/rfc7519) values often carry a [JWS](https://www.rfc-editor.org/rfc/rfc7515) signature. The signed input is the Base64URL-encoded header, a literal dot, and the Base64URL-encoded payload:

```text
base64url(header) + "." + base64url(payload)
```

In this relationship, JWT is the token format carrying claims, JWS is the signing format protecting that token content, and [JWKS](https://www.rfc-editor.org/rfc/rfc7517) is the published key set used by verifiers to obtain the correct public key.

The three pieces fit together like this:

```mermaid
graph TD
    PRIV[private signing key] --> SIGN[sign with JWS]
    HEADER[JWT header]
    PAYLOAD[JWT payload claims]
    HEADER --> SIGN
    PAYLOAD --> SIGN
    SIGN --> TOKEN[signed JWT]
    TOKEN --> VERIFY[verifier reads alg and kid]
    JWKS[JWKS published public keys] --> VERIFY
    CERT[X.509 certificate or chain] --> VERIFY
    VERIFY --> RESULT[signature validation]
```

PKI enters the flow when the verifier receives the signing public key through an X.509 certificate, a certificate chain, or a [JWKS](https://www.rfc-editor.org/rfc/rfc7517) entry derived from that key. The JWT is signed with the private key. The certificate carries the matching public key and can be validated through the normal CA chain.

### JWT header fields and external key metadata that commonly interact with PKI

These items connect the token to a key distribution or certificate flow. The first four are JOSE header fields carried inside the JWT. JWKS is a separate published key set used by the verifier.

| Item | Where it appears | Meaning |
| --- | --- | --- |
| `alg` | JWT header | signature algorithm such as `RS256` or `ES256` |
| `kid` | JWT header | key identifier used to select the correct public key |
| `x5c` | JWT header | certificate chain embedded in the header as Base64 DER certificates |
| `x5t` / `x5t#S256` | JWT header | certificate thumbprint used to match a certificate |
| JWKS key set | external JSON document | published public keys used for verification |

The certificate identity and the JWT claims are separate checks. A valid certificate chain confirms the public key source. JWT validation still evaluates claims such as `iss`, `aud`, `exp`, and `nbf`.

### Sign a JWT with RS256

The following example uses an RSA private key for signing and a certificate carrying the matching public key:

```bash
openssl genrsa -out jwt-signing.key 2048

openssl req -new -x509 \
  -key jwt-signing.key \
  -subj "/CN=jwt-signer.example" \
  -days 365 \
  -out jwt-signing.crt

openssl pkey -in jwt-signing.key -pubout -out jwt-signing.pub
```

Prepare the header and payload:

```bash
printf '%s' '{"alg":"RS256","typ":"JWT","kid":"demo-rsa-1"}' > jwt-header.json
printf '%s' '{"sub":"alice","iss":"https://issuer.example","aud":"api://demo","iat":1766361600,"exp":1766365200}' > jwt-payload.json
```

Encode the two JSON objects with Base64URL, build the signing input, and sign it:

```bash
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

HEADER=$(cat jwt-header.json | b64url)
PAYLOAD=$(cat jwt-payload.json | b64url)

printf '%s.%s' "$HEADER" "$PAYLOAD" > jwt-signing-input.txt

openssl dgst -sha256 \
  -sign jwt-signing.key \
  -out jwt-signature.bin \
  jwt-signing-input.txt

SIGNATURE=$(cat jwt-signature.bin | b64url)

printf '%s.%s\n' "$(cat jwt-signing-input.txt)" "$SIGNATURE" > token.jwt
cat token.jwt
```

The resulting `token.jwt` has the normal three-part JWT layout:

```text
header.payload.signature
```

### Verify the JWT signature with the certificate

Verification uses the public key from the certificate. Certificate-chain validation and JWT-signature validation are separate steps:

```bash
openssl verify -CAfile jwt-signing.crt jwt-signing.crt

openssl x509 -in jwt-signing.crt -pubkey -noout > jwt-cert.pub

b64url_decode() {
  tr '_-' '/+' \
    | awk '{ pad = (4 - length($0) % 4) % 4; printf "%s", $0; while (pad--) printf "="; }' \
    | openssl base64 -d -A
}

cut -d. -f1,2 token.jwt > jwt-verify-input.txt
cut -d. -f3 token.jwt | b64url_decode > jwt-verify-signature.bin

openssl dgst -sha256 \
  -verify jwt-cert.pub \
  -signature jwt-verify-signature.bin \
  jwt-verify-input.txt
```

That verifies the RS256 signature over the reconstructed `header.payload` bytes from `token.jwt`. With a CA-issued certificate, the `-CAfile` input changes from the self-signed lab certificate to the issuing CA bundle or trust anchor used in that environment. Full JWT validation also parses the token, selects the key by `kid` when several keys exist, and evaluates the application claims.

## Let’s Encrypt file layout

[Let’s Encrypt](https://letsencrypt.org/) certificates on Linux systems using [Certbot](https://certbot.eff.org/) commonly appear under `/etc/letsencrypt/live/<name>/` with this layout:

| File | Meaning |
| --- | --- |
| `privkey.pem` | private key |
| `cert.pem` | leaf certificate only |
| `chain.pem` | intermediate chain only |
| `fullchain.pem` | leaf certificate followed by intermediates |

This maps directly to many web server settings.

Let’s Encrypt issues certificates through the [ACME](https://en.wikipedia.org/wiki/Automatic_Certificate_Management_Environment) protocol. The CA must verify control of the requested DNS name before issuing the certificate, so DNS and certificate identity are directly related:

- if a certificate is requested for `example.com`, the certificate SAN typically contains `DNS:example.com`
- if a certificate is requested for `api.example.com`, the CA validates control of `api.example.com`, and the issued certificate SAN contains `DNS:api.example.com`
- the public DNS name being validated is the same identity that later needs to match during TLS hostname verification

Common ACME challenge types are:

| Challenge type | Validation method | Practical use |
| --- | --- | --- |
| `http-01` | CA fetches a token over HTTP from the requested host name | common for public web servers on port 80 |
| `dns-01` | CA checks a DNS TXT record under `_acme-challenge.<name>` | used for wildcard certificates and DNS-based validation flows |
| `tls-alpn-01` | CA connects with TLS and validates a temporary certificate over ALPN | used by some reverse-proxy and automation setups |

Examples:

- certificate for `example.com` -> SAN needs `DNS:example.com`
- wildcard certificate for `*.example.com` -> ACME commonly uses `dns-01`
- certificate for `app.example.com` -> the validation target is `app.example.com`, not only the parent zone `example.com`

### Checking DNS records used by ACME

A [CNAME](https://en.wikipedia.org/wiki/CNAME_record) record may delegate the ACME validation name to another zone, and a [TXT](https://en.wikipedia.org/wiki/TXT_record) record commonly carries the `dns-01` challenge token.

Check whether `_acme-challenge` is delegated through CNAME:

```bash
dig +short CNAME _acme-challenge.example.com
```

or with `nslookup`:

```bash
nslookup -type=CNAME _acme-challenge.example.com
```

Check the TXT challenge record directly:

```bash
dig +short TXT _acme-challenge.example.com
```

or with `nslookup`:

```bash
nslookup -type=TXT _acme-challenge.example.com
```

If DNS delegation is used, the effective TXT record may live under the CNAME target rather than directly in the original zone.

## Nginx HTTPS configuration

[Nginx](https://nginx.org/) commonly uses one certificate file and one private key file for a normal server-side TLS setup. A separate port 80 server block can redirect plain HTTP requests to HTTPS:

```nginx
server {
    listen 80;
    server_name example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name example.com;

    ssl_certificate     /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;

    location / {
        root /usr/share/nginx/html;
        index index.html;
    }
}
```

In that pattern, port 80 accepts the initial HTTP request and immediately redirects it to the same host and request URI on HTTPS.

For a local CA-signed certificate created earlier, `ssl_certificate` can point to `server.crt` if the server does not need to send intermediates, or to a concatenated chain file when intermediates exist:

```bash
cat server.crt intermediate-ca.crt > fullchain.pem
```

With [Nginx](https://nginx.org/) and [Certbot](https://certbot.eff.org/) together, the common mapping is:

- `ssl_certificate` -> `/etc/letsencrypt/live/example.com/fullchain.pem`
- `ssl_certificate_key` -> `/etc/letsencrypt/live/example.com/privkey.pem`

In that setup, Certbot obtains and renews the certificate through ACME, while Nginx serves HTTPS using the renewed files from the Let’s Encrypt live directory.

The file referenced by `ssl_certificate_key` can be an unencrypted private key or a passphrase-encrypted private key. Nginx supports encrypted keys, but it must be able to obtain the passphrase when loading the configuration. In unattended service operation, the common choices are either an unencrypted runtime key file protected by file permissions, or an encrypted key together with [`ssl_password_file`](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_password_file).

Example with an encrypted key and a passphrase file:

```nginx
server {
    listen 443 ssl;
    server_name example.com;

    ssl_certificate     /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;
    ssl_password_file   /etc/nginx/tls/key-passphrase.txt;
}
```

The password file contains one passphrase candidate per line. Nginx tries those values to decrypt the private key at startup or reload time. Without `ssl_password_file`, an encrypted key typically causes a passphrase prompt during key loading, which does not fit normal non-interactive service startup well.

### Multiple DNS names on one IP

Several DNS names can point to the same IP address:

```text
app.example.com  -> 203.0.113.10
api.example.com  -> 203.0.113.10
admin.example.com -> 203.0.113.10
```

Nginx handles that with separate `server` blocks and `server_name` matching. This is name-based virtual hosting: the IP address is shared, and the requested host name selects the site.

Example:

```nginx
server {
    listen 443 ssl;
    server_name app.example.com;
    ssl_certificate     /etc/nginx/tls/app-fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/app-privkey.pem;
}

server {
    listen 443 ssl;
    server_name api.example.com;
    ssl_certificate     /etc/nginx/tls/api-fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/api-privkey.pem;
}
```

For HTTPS, two different protocol layers matter:

- the TLS layer uses the requested server name through SNI to select the certificate during the handshake
- the HTTP layer uses the `Host` header to select the request destination after TLS has already been established

That means `curl -H "Host: ..."` is enough to test HTTP virtual hosting, but not enough by itself to test HTTPS certificate selection. For HTTPS, the URL host or `--resolve` entry must also match the certificate name.

The practical flow is:

1. DNS or `--resolve` chooses the target IP address
2. the TLS handshake sends the SNI host name
3. Nginx selects the matching certificate for that SNI name
4. the client verifies that the certificate SAN matches the requested host name
5. after TLS is established, the HTTP `Host` header routes the request inside the web server or application

Test plain HTTP name-based routing without DNS:

```bash
curl http://127.0.0.1/ -H "Host: app.example.com"
curl http://127.0.0.1/ -H "Host: api.example.com"
```

Test HTTPS name-based routing and certificate matching against a local IP:

```bash
curl --cacert demo-ca.crt \
  --resolve app.example.com:443:127.0.0.1 \
  https://app.example.com/
```

If the request also needs an explicit `Host` header for application-level testing, it can be added, but the TLS name still comes from the URL and `--resolve` mapping:

```bash
curl --cacert demo-ca.crt \
  --resolve app.example.com:443:127.0.0.1 \
  https://app.example.com/ \
  -H "Host: app.example.com"
```

### TCP TLS passthrough with SNI

Nginx can also work below HTTP at the TCP layer with the `stream` module. In that mode, Nginx can inspect the TLS ClientHello, read the SNI host name, and route the TCP connection to different upstream servers without terminating TLS itself.

Example:

```nginx
stream {
    map $ssl_preread_server_name $backend {
        api.example.com   api_backend;
        app.example.com   app_backend;
        default           default_backend;
    }

    upstream api_backend {
        server 10.0.0.11:443;
    }

    upstream app_backend {
        server 10.0.0.12:443;
    }

    upstream default_backend {
        server 10.0.0.13:443;
    }

    server {
        listen 443;
        proxy_pass $backend;
        ssl_preread on;
    }
}
```

In that configuration:

- the traffic is proxied as raw TCP
- Nginx reads the SNI host name from the TLS handshake
- the backend server, not Nginx, presents the certificate and completes the TLS session

This is TLS passthrough traffic for TCP with SNI-based routing. It is Layer 4 proxying, not normal HTTP reverse proxying, because Nginx does not decrypt the HTTPS request and cannot inspect HTTP headers, paths, or methods in that mode.

### DNS SRV records for host and port

Standard DNS `A` and `AAAA` records map a name to an IP address only. They do not publish a TCP or UDP port.

When DNS also needs to publish a port, the relevant record type is an [SRV record](https://en.wikipedia.org/wiki/SRV_record). An SRV record maps a **service name** to a **target host** and **port**.

Example:

```text
_https._tcp.api.example.com.  IN SRV 10 5 8443 edge.example.com.
edge.example.com.             IN A   203.0.113.10
```

That means:

- service: `_https`
- protocol: `_tcp`
- target host: `edge.example.com`
- port: `8443`

In an Nginx deployment, that can describe where a service is reachable, but Nginx does not automatically make clients use SRV. The client code, library, or application must explicitly support SRV lookups and must connect to the returned host and port.

Practical implications:

- a browser opening `https://api.example.com/` does not normally query SRV and does not switch to port `8443` because of an SRV record
- many HTTP clients also ignore SRV unless that behavior is implemented in the client code
- SRV is more common with protocols and clients that define SRV-based discovery explicitly

Example with a MongoDB replica set:

```text
_mongodb._tcp.rs0.db.example.com.  IN SRV 0 0 27017 mongo1.db.example.com.
_mongodb._tcp.rs0.db.example.com.  IN SRV 0 0 27017 mongo2.db.example.com.
_mongodb._tcp.rs0.db.example.com.  IN SRV 0 0 27017 mongo3.db.example.com.

rs0.db.example.com.                IN TXT "replicaSet=rs0&authSource=admin"

mongo1.db.example.com.             IN A   203.0.113.21
mongo2.db.example.com.             IN A   203.0.113.22
mongo3.db.example.com.             IN A   203.0.113.23
```

In that example, the SRV name `_mongodb._tcp.rs0.db.example.com` publishes three MongoDB hosts on port `27017`, and the TXT record publishes connection options such as the replica set name.

`mongosh` can connect through the SRV-based URI form:

```bash
mongosh "mongodb+srv://dbuser@rs0.db.example.com/"
```

With TLS CA validation:

```bash
mongosh "mongodb+srv://dbuser@rs0.db.example.com/" \
  --tls \
  --tlsCAFile demo-ca.crt
```

When the deployment also requires a client certificate:

```bash
mongosh "mongodb+srv://dbuser@rs0.db.example.com/" \
  --tls \
  --tlsCAFile demo-ca.crt \
  --tlsCertificateKeyFile mongo-client.pem
```

So SRV can publish **host + port**, but only clients that are written to resolve and honor SRV records use that information.

### Configuring Nginx for mTLS

To support [mutual TLS](https://en.wikipedia.org/wiki/Mutual_authentication#mTLS), Nginx must do two TLS checks in the same server block:

1. present its own server certificate to the client
2. request and validate a client certificate against a trusted client CA

Minimal example:

```nginx
server {
    listen 443 ssl;
    server_name api.example.com;

    ssl_certificate           /etc/nginx/tls/server-fullchain.pem;
    ssl_certificate_key       /etc/nginx/tls/server.key;

    ssl_client_certificate    /etc/nginx/tls/client-ca.crt;
    ssl_verify_client         on;
    ssl_verify_depth          2;

    location / {
        root /usr/share/nginx/html;
        index index.html;
    }
}
```

Main directives:

- `ssl_certificate` and `ssl_certificate_key` define the server identity presented by Nginx
- `ssl_client_certificate` defines the CA certificate or CA bundle Nginx uses to validate client certificates
- `ssl_verify_client on` requires the client to send a valid certificate
- `ssl_verify_depth` limits how deep the client certificate chain may be

The client CA used for mTLS does not need to be self-generated. It can be an internal enterprise CA, a managed private PKI, or another external issuer used for client certificates. In that case, `ssl_client_certificate` still points to the CA certificate or CA bundle that issued the client certificates. Nginx verifies the client certificate chain against those CA certificates, not against a bare public key and not against the client leaf certificate itself.

For the server side, `ssl_certificate` typically points to the server leaf certificate plus intermediate certificates as a full chain file, while `ssl_certificate_key` points to the matching server private key.

In that configuration, the handshake succeeds only when:

- the client trusts the server certificate chain
- the client certificate chains to one of the CAs configured in `ssl_client_certificate`
- the client certificate is valid for client authentication

That validation step establishes that the client identity comes from a trusted CA and is structurally valid for mTLS. It does not by itself decide what the client is authorized to access inside the application.

If the client certificate is missing or fails validation, Nginx rejects the request during the TLS handshake before normal HTTP request processing.

### Mutual TLS with Nginx and curl

The following example applies that mTLS configuration with [Nginx](https://nginx.org/) as the server and [`curl`](https://curl.se/) as the client.

#### Server configuration

This Nginx configuration presents the server certificate and requires a client certificate signed by the configured client CA:

```nginx
server {
    listen 443 ssl;
    server_name localhost;

    ssl_certificate           /etc/nginx/tls/server.crt;
    ssl_certificate_key       /etc/nginx/tls/server.key;

    ssl_client_certificate    /etc/nginx/tls/demo-ca.crt;
    ssl_verify_client         on;
    ssl_verify_depth          2;

    location / {
        return 200 "mTLS OK\n";
    }
}
```

#### Client request with certificate

The client sends its certificate and private key:

```bash
curl \
  --cacert demo-ca.crt \
  --cert client.crt \
  --key client.key \
  https://localhost/
```

In this lab, `demo-ca.crt` is the self-generated CA certificate created earlier with `openssl req -x509`. It is not the server certificate and it is not a publicly signed certificate. It is the local trust anchor for the demo.

In the example, the same demo CA signs both `server.crt` and `client.crt`, so:

- the client uses `--cacert demo-ca.crt` to trust the CA that issued the server certificate
- Nginx uses `ssl_client_certificate /etc/nginx/tls/demo-ca.crt;` to trust the CA that issued the client certificate

That means the demo uses one private CA for both server-side TLS and mTLS client-certificate validation. This is common in small examples because it keeps the setup short, but it is not a protocol requirement.

In other deployments, the CA roles can be separated:

- the server certificate may be signed by a public Web PKI CA or by an internal server CA
- the client certificates used for mTLS are usually signed by a private internal CA dedicated to client or workload identity

Example:

```text
public client browser
  -> trusts ISRG Root X1 in its OS/browser trust store
  -> connects to https://api.example.com
  -> receives server certificate signed through Let's Encrypt

Nginx server
  -> presents api.example.com server certificate issued by Let's Encrypt
  -> requests a client certificate for mTLS
  -> validates that client certificate against Corp Client Root CA

employee device or service client
  -> sends client certificate issued by Corp Client Root CA
```

In that arrangement, the server-side HTTPS certificate belongs to the public Web PKI path used by browsers, while the mTLS client certificate belongs to a separate private enterprise PKI path used only for client identity.

Matching Nginx configuration:

```nginx
server {
    listen 443 ssl;
    server_name api.example.com;

    ssl_certificate           /etc/letsencrypt/live/api.example.com/fullchain.pem;
    ssl_certificate_key       /etc/letsencrypt/live/api.example.com/privkey.pem;

    ssl_client_certificate    /etc/nginx/tls/corp-client-root-ca.crt;
    ssl_verify_client         on;
    ssl_verify_depth          2;

    location / {
        proxy_pass http://app_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Client-Verify $ssl_client_verify;
        proxy_set_header X-Client-DN $ssl_client_s_dn;
    }
}
```

In this configuration, `ssl_certificate` and `ssl_certificate_key` belong to the public server-certificate chain, while `ssl_client_certificate` points to a different CA bundle used only to validate client certificates.

Matching `curl` call when testing against a specific IP with `--resolve`:

```bash
curl \
  --resolve api.example.com:443:127.0.0.1 \
  --cert client.crt \
  --key client.key \
  https://api.example.com/
```

Here:

- `--resolve api.example.com:443:127.0.0.1` makes `curl` connect to `127.0.0.1` while still using `api.example.com` for SNI and hostname validation
- `--cert client.crt` and `--key client.key` provide the mTLS client identity issued by `Corp Client Root CA`
- no extra `--cacert` is needed when the server certificate chains to a public CA already trusted by the client system

If the server certificate were instead issued by an internal server CA, the call would also need the server CA trust anchor, for example:

```bash
curl \
  --resolve api.example.com:443:127.0.0.1 \
  --cacert corp-server-root-ca.crt \
  --cert client.crt \
  --key client.key \
  https://api.example.com/
```

So `demo-ca.crt` in this section is the mTLS client CA and, in this specific lab, also the CA that issued the server certificate.

#### Client certificate packaged as PFX

When the client certificate is stored in PKCS#12 form:

```bash
curl \
  --cacert demo-ca.crt \
  --cert client.p12:mypassword \
  --cert-type P12 \
  https://localhost/
```

#### What each side validates

- the client validates the server certificate against a trusted CA
- the server validates the client certificate against `ssl_client_certificate`
- both sides verify hostname or identity rules relevant to their role

### Nginx as a reverse proxy that terminates mTLS

Nginx can sit in front of an application server, perform the TLS and client-certificate validation itself, and then proxy the request onward without mTLS. This removes certificate handling from the upstream application and centralizes it at the reverse proxy.

In that model:

1. the client uses mTLS only with Nginx
2. Nginx validates the client certificate
3. Nginx forwards the request to the upstream service over plain HTTP or over HTTPS without client certificates
4. the upstream service receives identity information through proxy headers if needed

Example:

```nginx
upstream app_backend {
    server 127.0.0.1:8080;
}

server {
    listen 443 ssl;
    server_name api.example.com;

    ssl_certificate           /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key       /etc/nginx/tls/privkey.pem;

    ssl_client_certificate    /etc/nginx/tls/client-ca.crt;
    ssl_verify_client         on;
    ssl_verify_depth          2;

    location / {
        proxy_pass http://app_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Client-Verify $ssl_client_verify;
        proxy_set_header X-Client-DN $ssl_client_s_dn;
        proxy_set_header X-Client-Cert $ssl_client_escaped_cert;
    }
}
```

What this does:

- `ssl_client_certificate` defines the CA used by Nginx to validate client certificates
- `ssl_verify_client on` makes the client certificate mandatory
- `proxy_pass http://app_backend` forwards the request after Nginx has already completed TLS and mTLS validation
- `X-Client-DN` and related headers let the upstream application read the authenticated client identity if the application needs it

This pattern is commonly called **mTLS termination** or **TLS offload at the reverse proxy**. The upstream server no longer sees the original TLS client certificate directly unless Nginx forwards certificate details in headers and the application is designed to trust and interpret those headers safely.

## TLS interception and trusted CA proxies

Some environments place a TLS-inspecting proxy between the client and the destination server. In that model, there are two separate TLS sessions rather than one end-to-end TLS session:

1. client -> inspection proxy
2. inspection proxy -> destination server

The proxy terminates the client-side TLS connection, reads or rewrites the HTTP traffic, and then creates a new TLS connection to the real destination server. For the client side to accept that replacement certificate without a validation error, the client must trust a CA certificate that can issue the proxy-generated leaf certificates.

This is sometimes called TLS inspection, HTTPS interception, or a trusted CA proxy. The trust model is the key point: the client is no longer validating the destination server certificate directly. It is validating a certificate presented by the proxy and issued by a CA that the client trust store accepts.

This is not fully transparent to a correctly validating client unless one of these conditions exists:

- the client trust store already contains the inspection CA
- the client is configured to trust that CA for the session or host
- certificate validation is weakened or disabled

From the destination server side, the server normally sees the proxy as the TLS client, not the original client device. From the client side, the certificate issuer may appear as an enterprise or proxy CA rather than the public CA normally used by the site. Certificate pinning or other explicit certificate expectations usually break this model.

The proxy can be operationally transparent at the network-routing layer, but not cryptographically transparent to certificate validation. The client still has to trust the replacement certificate chain that the proxy presents.

Inspect the certificate chain and issuer presented to the client:

```bash
openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null
```

In the output, compare the leaf-certificate subject and issuer with the expected public CA chain. If a TLS-inspecting proxy is in the path, the issuer shown to the client may be a local enterprise or inspection CA rather than the site's normal public issuer.

Show the same connection with `curl` verbose output:

```bash
curl -v https://example.com/
```

With verbose output, `curl` shows the peer certificate details, the host name it validates, and whether the presented certificate chain was accepted by the local trust store.

## Testing HTTPS servers with OpenSSL and curl

Various examples follow.

### Show the presented certificate and chain

```bash
openssl s_client -connect localhost:443 -servername localhost </dev/null
```

For a local CA flow, the same pattern can be used like this:

```bash
openssl s_client -connect localhost:443 -servername localhost -showcerts </dev/null 2>/dev/null \
  | awk '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/ { print }' \
  > localhost-chain.pem

awk '
BEGIN { cert = 0 }
/-----BEGIN CERTIFICATE-----/ { cert++; file = (cert == 1 ? "localhost-leaf.pem" : "localhost-intermediate-chain.pem") }
{ print >> file }
/-----END CERTIFICATE-----/ { close(file) }
' localhost-chain.pem

openssl verify -CAfile demo-ca.crt localhost-leaf.pem

openssl verify \
  -CAfile demo-ca.crt \
  -untrusted localhost-intermediate-chain.pem \
  localhost-leaf.pem
```

### Validate against a custom CA

```bash
curl --cacert demo-ca.crt https://localhost/
```

### Inspect only the HTTP headers

```bash
curl -I --cacert demo-ca.crt https://localhost/
```

If the CA is not trusted by the operating system trust store, `curl` needs `--cacert` unless the CA has been installed into the relevant trust store.

## Common failure cases

| Symptom | Typical cause | Check |
| --- | --- | --- |
| hostname mismatch | SAN does not contain the requested DNS name or IP | `openssl x509 -in cert.pem -noout -ext subjectAltName` |
| certificate verify failed | missing CA or intermediate chain | `openssl verify` and `openssl s_client -showcerts` |
| key values mismatch | certificate and private key are not from the same pair | compare derived public keys |
| unsupported format | software expects PEM but the file is DER or PKCS#12 | inspect and convert with OpenSSL |
| passphrase prompt at service start | encrypted private key loaded by a non-interactive process | inspect key encryption state |
| mTLS handshake failure | client cert missing, wrong CA, or wrong EKU | inspect `clientAuth` EKU and CA path |
| browser trusts but CLI does not | browser and CLI use different trust stores | test with explicit `--cacert` |

## Revocation and status checks

Certificate validity in practice can also depend on revocation data:

- **CRL**: certificate revocation list published by the issuer
- **OCSP**: online status query for a certificate

OpenSSL can inspect OCSP-related fields in a certificate:

```bash
openssl x509 -in server.crt -noout -ocsp_uri -issuer -serial
```

Revocation handling details are platform- and application-specific. Many internal lab setups omit live revocation infrastructure entirely.

Practical behavior also varies across clients and operating systems. Some environments perform revocation checks only when explicitly configured, some soft-fail when the revocation responder cannot be reached, and some CLI tools do not perform live revocation checks by default.

## Practical checklist

When handling an unknown certificate package, the normal sequence is:

1. identify each file type and whether it contains a certificate, key, CSR, or bundle
2. inspect subject, issuer, dates, SAN, and key usage
3. confirm whether the private key is encrypted
4. confirm that the certificate matches the private key
5. determine the trust anchor and intermediate chain
6. convert into the format expected by the target software
7. verify the chain with `openssl verify`
8. test the live endpoint with `openssl s_client` or `curl`

## Minimal end-to-end lab

The following sequence creates a CA, signs a server certificate and a client certificate, then tests mTLS:

```bash
# CA
openssl genrsa -out demo-ca.key 4096
openssl req -x509 -new -key demo-ca.key -sha256 -days 3650 \
  -out demo-ca.crt \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Demo CA/CN=Demo Root CA" \
  -addext "basicConstraints=critical,CA:true,pathlen:1" \
  -addext "keyUsage=critical,keyCertSign,cRLSign"

# Server
openssl req -new -newkey rsa:2048 -nodes \
  -keyout server.key -out server.csr \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=localhost"
openssl x509 -req -in server.csr -CA demo-ca.crt -CAkey demo-ca.key \
  -CAcreateserial -out server.crt -days 825 -sha256 \
  -extfile <(printf '%s\n' \
    'basicConstraints=critical,CA:false' \
    'keyUsage=critical,digitalSignature,keyEncipherment' \
    'extendedKeyUsage=serverAuth' \
    'subjectAltName=DNS:localhost,IP:127.0.0.1')

# Client
openssl req -new -newkey rsa:2048 -nodes \
  -keyout client.key -out client.csr \
  -subj "/C=FI/ST=Uusimaa/L=Helsinki/O=Example/CN=demo-client"
openssl x509 -req -in client.csr -CA demo-ca.crt -CAkey demo-ca.key \
  -CAcreateserial -out client.crt -days 825 -sha256 \
  -extfile <(printf '%s\n' \
    'basicConstraints=critical,CA:false' \
    'keyUsage=critical,digitalSignature' \
    'extendedKeyUsage=clientAuth')
```

The final test request is:

```bash
curl --cacert demo-ca.crt --cert client.crt --key client.key https://localhost/
```

In Bash environments without process substitution support in the target shell, replace the inline `-extfile <(...)` form with physical `.cnf` files as shown in the earlier examples.

## Minimal MongoDB TLS example

[MongoDB](https://www.mongodb.com/docs/manual/tutorial/configure-ssl/) commonly uses one PEM file that contains both the server private key and the server certificate, plus a CA file that clients trust.

Create the server PEM file from the earlier server key and certificate:

```bash
cat server.key server.crt > mongo-server.pem
```

If a client certificate is also needed for mTLS, build a client PEM the same way:

```bash
cat client.key client.crt > mongo-client.pem
```

### Server-side configuration

Current MongoDB versions use `tls` settings:

```yaml
net:
  port: 27017
  tls:
    mode: requireTLS
    certificateKeyFile: /etc/mongo/tls/mongo-server.pem
    CAFile: /etc/mongo/tls/demo-ca.crt
    allowConnectionsWithoutCertificates: true
```

This configuration requires encrypted transport, presents the server certificate, and validates clients against `demo-ca.crt` only when client certificates are actually sent. Password authentication can still be used at the MongoDB protocol layer.

### Client connection

Server-authenticated TLS only:

```bash
mongosh "mongodb://localhost:27017/?tls=true" \
  --tlsCAFile demo-ca.crt
```

Mutual TLS with a client certificate:

```bash
mongosh "mongodb://localhost:27017/?tls=true" \
  --tlsCAFile demo-ca.crt \
  --tlsCertificateKeyFile mongo-client.pem
```

### Practical file mapping

| MongoDB setting or option | File |
| --- | --- |
| `certificateKeyFile` | server PEM containing private key and server certificate |
| `CAFile` / `--tlsCAFile` | CA certificate or CA bundle trusted for verification |
| `--tlsCertificateKeyFile` | client PEM containing private key and client certificate |

Older MongoDB examples may use `ssl` option names. Current configuration uses `tls` naming for the same certificate concepts.

## OpenVPN CA, server, and client certificate files

[OpenVPN](https://openvpn.net/community-resources/reference-manual-for-openvpn-2-6/) certificate-based deployments usually keep the CA, server identity, client identities, optional TLS control-channel keying material, and revocation state as separate files. [Easy-RSA](https://easy-rsa.readthedocs.io/) is a wrapper around OpenSSL that initializes the CA database, creates the key and certificate files, applies the server/client certificate extensions, and generates revocation data.

### Common files in an Easy-RSA PKI

| File | Meaning | Typical OpenVPN use |
| --- | --- | --- |
| `pki/ca.crt` | CA certificate | referenced by both server and client with `ca` |
| `pki/private/ca.key` | CA private key | used only while signing or revoking certificates |
| `pki/issued/server.crt` | server certificate | referenced by server `cert` |
| `pki/private/server.key` | server private key | referenced by server `key` |
| `pki/issued/client1.crt` | client certificate | referenced by client `cert` |
| `pki/private/client1.key` | client private key | referenced by client `key` |
| `pki/dh.pem` | finite-field Diffie-Hellman parameters | referenced by server `dh` when that mode is used |
| `ta.key` | static HMAC key for `tls-auth` | referenced by both sides with `tls-auth` |
| `pki/crl.pem` | certificate revocation list | referenced by server `crl-verify` |

OpenVPN server configuration commonly points at the server-side files like this:

```conf
ca ca.crt
cert server.crt
key server.key
dh dh.pem
tls-auth ta.key 0
crl-verify crl.pem
```

An OpenVPN client configuration commonly points at the CA and client identity files like this:

```conf
ca ca.crt
cert client1.crt
key client1.key
tls-auth ta.key 1
```

### How the OpenVPN files relate

The main certificate and key files fit together like this:

```mermaid
graph TD
    CAKEY[ca.key] --> SIGN[signs certificates]
    SIGN --> CACERT[ca.crt]
    SIGN --> SERVERCERT[server.crt]
    SIGN --> CLIENTCERT[client1.crt]

    SERVERKEY[server.key] --> SERVERCERT
    CLIENTKEY[client1.key] --> CLIENTCERT

    CACERT --> SERVERVERIFY[client verifies server certificate]
    CACERT --> CLIENTVERIFY[server verifies client certificate]

    DH[dh.pem if configured] --> TLSKEYX[TLS key exchange parameters]
    TA[ta.key] --> CTRL[tls-auth HMAC on control channel]
    CRL[crl.pem] --> REVOKE[server rejects revoked client certificates]
```

### Easy-RSA commands and rough OpenSSL equivalents

Easy-RSA mostly wraps a small set of OpenSSL operations plus CA-database bookkeeping. The direct OpenSSL commands below are representative rather than byte-for-byte identical to Easy-RSA's generated commands and config.

| Easy-RSA step | Main result | Rough OpenSSL equivalent |
| --- | --- | --- |
| `easyrsa init-pki` | creates `pki` directory, serial/index files, and CA working layout | create CA working directories plus `serial`, `index.txt`, and config files for `openssl ca` |
| `easyrsa build-ca` | creates `ca.key` and `ca.crt` | `openssl req -x509 -new -keyout ca.key -out ca.crt ...` |
| `easyrsa build-server-full server` | creates `server.key` and `server.crt` | `openssl genrsa`; `openssl req -new`; `openssl x509 -req` or `openssl ca` with server extensions |
| `easyrsa build-client-full client1` | creates `client1.key` and `client1.crt` | `openssl genrsa`; `openssl req -new`; `openssl x509 -req` or `openssl ca` with client extensions |
| `easyrsa gen-dh` | creates `dh.pem` | `openssl dhparam -out dh.pem 2048` |
| `openvpn --genkey secret ta.key` | creates `ta.key` | OpenVPN-specific command rather than an OpenSSL command |
| `easyrsa revoke client1` + `easyrsa gen-crl` | marks a certificate revoked and writes `crl.pem` | `openssl ca -revoke ...` plus `openssl ca -gencrl -out crl.pem` |

### Minimal direct OpenSSL sequence

This section shows the individual OpenSSL operations that correspond to the usual Easy-RSA workflow for a CA, one server certificate, and one client certificate.

Create a CA key and self-signed CA certificate:

```bash
openssl genrsa -out ca.key 4096

openssl req -x509 -new -key ca.key \
  -sha256 -days 3650 \
  -subj "/CN=OpenVPN CA" \
  -out ca.crt
```

Easy-RSA equivalent:

```bash
easyrsa init-pki
easyrsa build-ca nopass
```

Create a server key and CSR:

```bash
openssl genrsa -out server.key 4096

openssl req -new -key server.key \
  -subj "/CN=server" \
  -out server.csr
```

Easy-RSA equivalent:

```bash
easyrsa gen-req server nopass
```

Create a server extension file and sign the server CSR:

```bash
cat > server-ext.cnf <<'EOF'
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:vpn.example.com
EOF

openssl x509 -req -in server.csr \
  -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days 825 -sha256 \
  -extfile server-ext.cnf
```

Easy-RSA equivalent:

```bash
easyrsa sign-req server server
```

Easy-RSA can also do the server key generation, CSR creation, and signing in one step:

```bash
easyrsa build-server-full server nopass
```

Create a client key and CSR:

```bash
openssl genrsa -out client1.key 4096

openssl req -new -key client1.key \
  -subj "/CN=client1" \
  -out client1.csr
```

Easy-RSA equivalent:

```bash
easyrsa gen-req client1 nopass
```

Create a client extension file and sign the client CSR:

```bash
cat > client-ext.cnf <<'EOF'
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
EOF

openssl x509 -req -in client1.csr \
  -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out client1.crt -days 825 -sha256 \
  -extfile client-ext.cnf
```

Easy-RSA equivalent:

```bash
easyrsa sign-req client client1
```

Easy-RSA can also do the client key generation, CSR creation, and signing in one step:

```bash
easyrsa build-client-full client1 nopass
```

Generate optional additional files:

```bash
openssl dhparam -out dh.pem 2048

openvpn --genkey secret ta.key
```

Easy-RSA equivalent for the DH file:

```bash
easyrsa gen-dh
```

There is no Easy-RSA command for `ta.key`; that file is generated by OpenVPN itself:

```bash
openvpn --genkey secret ta.key
```

Those files are referenced from the OpenVPN configuration like this:

```conf
# server.conf
dh dh.pem
tls-auth ta.key 0
```

```conf
# client.ovpn
tls-auth ta.key 1
```

The `ta.key` file is the shared static HMAC key used by the `tls-auth` directive. The server uses direction `0` and the client uses direction `1`. The same shared-key file format is also used by `tls-crypt`.

The `dh.pem` file is used only by the server-side `dh` directive. It provides classic finite-field Diffie-Hellman parameters for TLS handshakes when that mode is configured.

Example where `dh.pem` is used:

```conf
port 1194
proto udp
dev tun
ca ca.crt
cert server.crt
key server.key
dh dh.pem
tls-auth ta.key 0
```

Example where `dh.pem` is not used:

```conf
port 1194
proto udp
dev tun
ca ca.crt
cert server.crt
key server.key
dh none
ecdh-curve prime256v1
tls-auth ta.key 0
```

In the second example, `dh none` disables the separate finite-field DH parameter file. That layout is used when the TLS key exchange is handled with elliptic-curve parameters instead of a standalone finite-field DH parameter file.

### OpenVPN TLS key-exchange and cipher options

The OpenVPN configuration can specify several different cryptographic choices. In certificate-based deployments, these settings are separate from the certificate files themselves.

| Config directive | Area | Meaning |
| --- | --- | --- |
| `dh dh.pem` | TLS key exchange | loads finite-field Diffie-Hellman parameters from a PEM file |
| `dh none` | TLS key exchange | disables separate finite-field DH parameters |
| `ecdh-curve prime256v1` | TLS key exchange | selects the elliptic-curve group for ECDH |
| `tls-groups ...` | TLS key exchange and signatures | sets the allowed TLS groups or curves |
| `tls-cipher ...` | TLS control channel | limits TLS 1.2 and older cipher suites |
| `tls-ciphersuites ...` | TLS control channel | limits TLS 1.3 cipher suites |
| `data-ciphers ...` | VPN data channel | sets the packet-encryption algorithms used after the TLS handshake |
| `tls-auth ta.key 0` / `tls-auth ta.key 1` | TLS control channel protection | adds an HMAC key on the control channel |
| `tls-crypt ta.key` | TLS control channel protection | encrypts and authenticates the control channel with a shared key |

These directives apply to different parts of the connection. The certificate and key files identify the peers. The TLS key-exchange settings decide how the session keys are established. The cipher settings decide which algorithms protect the control channel and the VPN data channel.

Example using finite-field DH:

```conf
port 1194
proto udp
dev tun
ca ca.crt
cert server.crt
key server.key
dh dh.pem
tls-auth ta.key 0
data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305
```

Example using elliptic-curve groups instead of a separate `dh.pem` file:

```conf
port 1194
proto udp
dev tun
ca ca.crt
cert server.crt
key server.key
dh none
ecdh-curve prime256v1
tls-auth ta.key 0
data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305
```

### `tls-groups` and newer hybrid groups

The `tls-groups` directive is a broader group-selection control. If `ecdh-curve` is not set, the ECDH group can be chosen from `tls-groups`. A configuration example is:

```conf
tls-groups X25519:secp256r1
```

Recent OpenVPN and TLS-library combinations can expose newer hybrid groups in that same `tls-groups` setting. When the local build lists such a group in `openvpn --show-groups`, a configuration can look like this:

```conf
dh none
tls-groups X25519MLKEM768:X25519:secp256r1
```

Availability of those hybrid group names depends on the OpenVPN build and the linked TLS library. Unsupported group names do not provide a fallback by themselves; the configured group list must be recognized by the local build.

The `openssl x509 -req ... -CA ...` signing form above is sufficient for issuing certificates, but it does not maintain the CA index and serial database that revocation and CRL generation normally use. Easy-RSA keeps that CA state automatically.

### Revocation and `crl.pem`

For normal OpenVPN operation, the server does not need a copy of every issued client certificate. At runtime it needs its own `server.crt` and `server.key`, the trusted CA certificate `ca.crt`, and optionally `dh.pem`, `ta.key`, and `crl.pem`. Each client needs its own `client.crt` and `client.key` plus the CA certificate and any shared `tls-auth` key.

Revocation is a separate CA-side task. To revoke a certificate later and generate `crl.pem`, the CA must keep its private key and CA database state, including the issued-certificate records, serial numbers, and revocation metadata that Easy-RSA stores under `pki`. A copy of the issued client certificate such as `client1.crt` is commonly kept with that CA state and is used directly by commands such as `openssl ca -revoke client1.crt`. The equivalent OpenSSL flow uses `openssl ca` with a CA configuration and index rather than only the standalone leaf files that OpenVPN uses at runtime.

Minimal CA working files for that manual CA state:

```bash
mkdir -p demo-ca/newcerts
touch demo-ca/index.txt
echo 1000 > demo-ca/serial
echo 1000 > demo-ca/crlnumber
cp ca.crt demo-ca/ca.crt
cp ca.key demo-ca/ca.key
```

Minimal CA config file for revocation and CRL generation:

```ini
[ ca ]
default_ca = demo_ca

[ demo_ca ]
dir = ./demo-ca
database = $dir/index.txt
new_certs_dir = $dir/newcerts
certificate = ./ca.crt
private_key = ./ca.key
serial = $dir/serial
crlnumber = $dir/crlnumber
default_md = sha256
default_crl_days = 30
default_days = 825
policy = policy_any

[ policy_any ]
commonName = supplied
```

With an `openssl ca` config pointing at those files, certificate issuance updates the CA database automatically:

```bash
openssl ca -config openssl-ca.cnf \
  -in client1.csr \
  -out client1.crt \
  -extensions usr_cert
```

The Easy-RSA equivalent for an already-created CSR is:

```bash
easyrsa import-req client1.csr client1
easyrsa sign-req client client1
```

That imports the CSR into the Easy-RSA PKI and signs it with the client-certificate profile. The issued certificate is then written under `pki/issued/client1.crt`, and the CA database state is updated under `pki`.

If the private key and CSR do not already exist, Easy-RSA can do all three steps itself: generate the client private key, create the CSR internally, and sign it. The Easy-RSA command for that one-step flow is:

```bash
easyrsa build-client-full client1 nopass
```

After that command, `index.txt` contains an issued-certificate record and `serial` advances to the next serial number. That is the state later used for `openssl ca -revoke ...` and `openssl ca -gencrl ...`.

Revoke a client certificate and generate a CRL:

```bash
openssl ca -config openssl-ca.cnf \
  -revoke client1.crt

openssl ca -config openssl-ca.cnf \
  -gencrl -out crl.pem
```

Easy-RSA equivalent:

```bash
easyrsa revoke client1
easyrsa gen-crl
```

That `crl.pem` file is then copied to the OpenVPN server and referenced directly from the server configuration. During client-certificate verification, OpenVPN reads that CRL and rejects any client certificate whose serial number appears in it:

```conf
crl-verify crl.pem
```

## SSH key pairs, per-user authorization, and PKI

SSH also uses asymmetric keys, but the common OpenSSH trust model is different from the X.509 certificate model used by TLS. The following sections separate the per-user login keys, the server host keys, and the cases where SSH uses its own CA-style certificate format.

### Per-user SSH key files

In normal SSH public-key authentication, each user generates a key pair locally. The private key stays with that user, and the public key is copied to the target account on each server that should accept that login.

| File | Meaning | Typical location |
| --- | --- | --- |
| `id_ed25519` | user's private SSH key | local `~/.ssh/` directory; never copied to the server |
| `id_ed25519.pub` | user's public SSH key | copied into the target account's `~/.ssh/authorized_keys` |
| `ssh_host_ed25519_key` | server host private key | server-side `/etc/ssh/`; never copied to clients |
| `ssh_host_ed25519_key.pub` | server host public key | presented to clients and recorded in `known_hosts` or validated through a host CA |

Example user-key generation:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -C "alice@example"
```

That command writes a private key file and the matching public key file. Different users normally generate different key pairs. A public key can be installed for more than one account or more than one server, but the private key still remains only with its owner.

### Copying the public key to a server account

Only the public key is copied to the server for login authorization. The server stores that public key as an allowed login key for one specific account.

Example with `ssh-copy-id`:

```bash
ssh-copy-id -i ~/.ssh/id_ed25519.pub alice@server.example
```

Equivalent manual flow:

```bash
cat ~/.ssh/id_ed25519.pub
```

The single-line public key output is appended to the target user's `~/.ssh/authorized_keys` file on the server. In the common OpenSSH layout, `~/.ssh` is owned by that user with mode `700`, and `authorized_keys` is mode `600`.

The important mapping is:

```text
[alice private key on client] <-> [alice public key in alice's authorized_keys on server]
```

That mapping is per account. Adding Alice's public key to Bob's `authorized_keys` would authorize Alice's key for Bob's account instead.

### How SSH uses the keys during login

The login flow uses the private and public halves in different places:

1. the client connects to `sshd` on the server
2. the server proves its host identity with its host private key, and the client checks the host public key against `known_hosts` or a configured host CA
3. the client proves user-key possession by signing SSH handshake data with the user's private key
4. the server verifies that signature against the public key listed in that account's `authorized_keys`

The server never needs the user's private key. The client never needs the server host private key. The shareable objects are the public keys.

### What is private and what is public

The private and public sides line up as follows:

| Object | Private or public | Who keeps it |
| --- | --- | --- |
| user login key such as `id_ed25519` | private | the user or the user's agent/token |
| user login key such as `id_ed25519.pub` | public | copied to each target account that should accept that user |
| server host key such as `ssh_host_ed25519_key` | private | the SSH server |
| server host key such as `ssh_host_ed25519_key.pub` | public | clients verify or pin it |

This is the same asymmetric-key split used by TLS certificates: the private key stays secret, and the public key is the part distributed to others. The main difference is how the identity and trust are recorded.

### How plain SSH keys relate to PKI

Default SSH public-key login is usually direct key authorization rather than full certificate-chain PKI. The server trusts a specific public key because that key appears in `authorized_keys`, and the client trusts the server host because the host key is pinned in `known_hosts` or distributed by local policy.

That means the default SSH model usually has:

- no CSR step
- no X.509 certificate carrying a subject and SAN
- no root-to-intermediate certificate chain
- no separate CA signature required for each user key

The trust anchor is the configured public key entry itself. That is why plain SSH key distribution is often described as key pinning or direct key authorization rather than certificate-based PKI.

### SSH certificates and SSH-specific CA signing

OpenSSH also supports its own certificate format. In that model, a CA signs an SSH public key, and the resulting SSH certificate is used together with the original private key. This is a CA-based trust model, but it is separate from X.509 and TLS certificates.

Example of signing a user public key with an SSH CA:

```bash
ssh-keygen -s user-ca \
  -I alice-2026-12 \
  -n alice \
  -V +52w \
  ~/.ssh/id_ed25519.pub
```

That writes an SSH certificate file such as `id_ed25519-cert.pub`. The user still authenticates with the original private key, but the server now validates the CA signature on the SSH certificate and checks whether the listed principal such as `alice` is allowed for that login. On the server side, the CA public key is commonly configured with `TrustedUserCAKeys`.

The host side has an equivalent model. A host key can be signed by an SSH host CA, and clients can trust that host CA instead of pinning each individual host key.

### Plain SSH keys, SSH certificates, and TLS certificates compared

These three models all use asymmetric cryptography, but they bind identity and trust in different ways.

| Aspect | Plain SSH public-key login | SSH certificate login | TLS / X.509 certificate login |
| --- | --- | --- | --- |
| user key generation | user runs `ssh-keygen` locally | user runs `ssh-keygen` locally, then CA signs the public key | subject generates key and CSR, then CA signs the CSR |
| trust anchor | exact key entry in `authorized_keys` or exact host key in `known_hosts` | SSH CA public key | trusted root or intermediate CA chain |
| public object distributed | raw SSH public key text | SSH public key plus SSH certificate file | X.509 certificate chain |
| identity binding | account or host is bound by local SSH configuration | CA-signed principals and validity interval inside the SSH certificate | subject, SAN, issuer, and extensions inside the X.509 certificate |
| private key location | stays with the client user or server host | stays with the client user or server host | stays with the server, client, or CA depending on the role |

In all three cases, the private key remains secret and the public side is distributed. The main distinction is whether trust comes from a directly configured public key, an SSH CA signature, or an X.509 CA chain.

## Using certificates in application code

Application code usually deals with certificates in two separate roles:

1. trusting the server CA for HTTPS server validation
2. sending a client certificate when mutual TLS is required

### Python HTTPS example

This example uses [`requests`](https://requests.readthedocs.io/) to trust a custom CA for server certificate validation:

```python
import requests

response = requests.get(
    "https://localhost:8443/",
    verify="demo-ca.crt",
    timeout=10,
)

print(response.status_code)
print(response.text)
```

Here, `verify="demo-ca.crt"` does not register a Python callback like the later C# example. `requests` passes that CA file to the underlying TLS stack through `urllib3` and Python's `ssl` module. The TLS handshake then uses `demo-ca.crt` as a trust anchor when OpenSSL validates the server certificate chain and hostname.

That means Python does the CA verification in the normal certificate-validation path:

- the server sends its certificate chain during the TLS handshake
- Python/OpenSSL tries to build a chain from that server certificate to a trusted CA in `demo-ca.crt`
- hostname verification checks that the requested host matches the certificate SAN entries

So `verify="demo-ca.crt"` is conceptually closer to "use this CA bundle for normal verification" than to "run custom certificate-validation code".

Mutual TLS with a client certificate and private key:

```python
import requests

response = requests.get(
    "https://localhost:8443/",
    verify="demo-ca.crt",
    cert=("client.crt", "client.key"),
    timeout=10,
)

print(response.status_code)
print(response.text)
```

If the client certificate and private key are combined into one PEM file, pass that file path as `cert`.

```python
import requests

response = requests.get(
    "https://localhost:8443/",
    verify="demo-ca.crt",
    cert="client.pem",
    timeout=10,
)
```

### C# HttpClient HTTPS example

This example uses [.NET `HttpClient`](https://learn.microsoft.com/dotnet/api/system.net.http.httpclient) with a custom trusted CA and an optional client certificate.

Unlike the Python example above, this C# sample uses `ServerCertificateCustomValidationCallback`, so the trust decision is made by explicit application code rather than only by the default CA-bundle validation path.

Server-authenticated TLS only:

```csharp
using System.Net.Http;
using System.Security.Cryptography.X509Certificates;

var ca = X509CertificateLoader.LoadCertificateFromFile("demo-ca.crt");

var handler = new HttpClientHandler
{
    ServerCertificateCustomValidationCallback = (request, cert, chain, errors) =>
    {
        if (cert is null || chain is null)
        {
            return false;
        }

        chain.ChainPolicy.ExtraStore.Add(ca);
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
        chain.ChainPolicy.VerificationFlags = X509VerificationFlags.AllowUnknownCertificateAuthority;

        var chainOk = chain.Build(cert);
        var root = chain.ChainElements[^1].Certificate;
        return chainOk && root.RawData.AsSpan().SequenceEqual(ca.RawData);
    }
};

using var http = new HttpClient(handler);
var response = await http.GetAsync("https://localhost:8443/");
Console.WriteLine((int)response.StatusCode);
Console.WriteLine(await response.Content.ReadAsStringAsync());
```

Mutual TLS with a client certificate in PKCS#12 form:

```csharp
using System.Net.Http;
using System.Security.Cryptography.X509Certificates;

var ca = X509CertificateLoader.LoadCertificateFromFile("demo-ca.crt");
var clientCert = X509CertificateLoader.LoadPkcs12FromFile(
    "client.p12",
    "mypassword",
    X509KeyStorageFlags.DefaultKeySet);

var handler = new HttpClientHandler();
handler.ClientCertificates.Add(clientCert);
handler.ServerCertificateCustomValidationCallback = (request, cert, chain, errors) =>
{
    if (cert is null || chain is null)
    {
        return false;
    }

    chain.ChainPolicy.ExtraStore.Add(ca);
    chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
    chain.ChainPolicy.VerificationFlags = X509VerificationFlags.AllowUnknownCertificateAuthority;

    var chainOk = chain.Build(cert);
    var root = chain.ChainElements[^1].Certificate;
    return chainOk && root.RawData.AsSpan().SequenceEqual(ca.RawData);
};

using var http = new HttpClient(handler);
var response = await http.GetAsync("https://localhost:8443/");
Console.WriteLine((int)response.StatusCode);
Console.WriteLine(await response.Content.ReadAsStringAsync());
```

In operating systems where the CA is already installed into the system trust store, the custom validation callback is often unnecessary. The client certificate is still added to `handler.ClientCertificates` when mTLS is required.