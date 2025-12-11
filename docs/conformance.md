# VIRDX DICOMweb Server - Conformance Statement (DRAFT)

NOTE: This project is a work in progress and the conformance statement is not accurate until a version 1.0.0 of the project is available. 

This document provides a DICOMweb conformance statement following DICOM PS3.2 Annex N.

---

## 1. Introduction

### 1.1 Revision History
| Version | Date | Description |
|---------|------|-------------|
| 0.1.0 | 2025-12-10 | Draft |

### 1.2 Audience
This document is intended for system integrators, PACS administrators, and anyone setting up, maintaining, or creating software that integrates with this DICOMweb server.

### 1.3 Remarks
VIRDX DICOMweb Server is a lightweight DICOM server built with Bun, providing DICOMweb REST APIs for storing, querying, and retrieving DICOM objects.

---

## 2. Networking

### 2.1 Implementation Model
- **Application Entity Title**: Configurable via `AE_TITLE` environment variable (default: `DICOM_SCP`)
- **HTTP Port**: Configurable via `HTTP_PORT` environment variable (default: 3000)

### 2.2 Physical Network
Standard TCP/IP network over HTTP/1.1.

---

## 3. DICOMweb Services

The server implements the following DICOMweb services as defined in DICOM PS3.18.

### 3.1 STOW-RS (Store)

**Role**: Origin Server

| Resource | Supported |
|----------|-----------|
| Store Instances | Yes |
| Store Instances to Study | Yes |

**Endpoints**:
- `POST /dicomweb/studies`
- `POST /dicomweb/studies/{study}`

**Accepted Media Types**:
| Media Type | Transfer Syntaxes |
|------------|-------------------|
| `multipart/related; type="application/dicom"` | All transfer syntaxes supported by dcmjs |

**Response**:
- Content-Type: `application/dicom+json`
- Status codes: 200 (success), 202 (partial), 409 (all failed)

**Behavior**:
- Stores files to `./dicom-files/{studyUID}/{seriesUID}/{sopUID}.dcm`
- Indexes metadata in SQLite database
- Detects and rejects duplicate SOP Instance UIDs

---

### 3.2 QIDO-RS (Query)

**Role**: Origin Server

| Resource | Supported |
|----------|-----------|
| Search for Studies | Yes |
| Search for Series | Yes |
| Search for Instances | Yes |

**Endpoints**:
- `GET /dicomweb/studies`
- `GET /dicomweb/studies/{study}/series`
- `GET /dicomweb/studies/{study}/series/{series}/instances`

**Query Parameters**:

*Study Level:*
| Parameter | Matching |
|-----------|----------|
| PatientID | Single Value, Wildcard |
| PatientName | Single Value, Wildcard |
| StudyDate | Single Value |
| StudyDescription | Single Value, Wildcard |
| AccessionNumber | Single Value, Wildcard |
| Modality | Single Value, Wildcard (via series) |
| limit | Pagination (max 1000) |
| offset | Pagination |
| includefield | Return field filtering |

*Series Level:*
| Parameter | Matching |
|-----------|----------|
| Modality | Single Value |
| SeriesNumber | Single Value |
| SeriesDescription | Single Value |

*Instance Level:*
| Parameter | Matching |
|-----------|----------|
| SOPClassUID | Single Value |

**Response Media Type**: `application/dicom+json`

---

### 3.3 WADO-RS (Retrieve)

**Role**: Origin Server

#### 3.3.1 Retrieve Instances

| Resource | Supported |
|----------|-----------|
| Retrieve Study | Yes |
| Retrieve Series | Yes |
| Retrieve Instance | Yes |
| Retrieve Frames | Yes |

**Endpoints**:
- `GET /dicomweb/studies/{study}`
- `GET /dicomweb/studies/{study}/series/{series}`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/frames/{frames}`

**Acceptable Media Types**:
| Media Type | Description |
|------------|-------------|
| `multipart/related; type="application/dicom"` | DICOM Part 10 files (default) |
| `application/dicom+json` | DICOM JSON metadata |
| `image/jpeg` | Rendered JPEG image |
| `image/png` | Rendered PNG image |

#### 3.3.2 Retrieve Metadata

**Endpoints**:
- `GET /dicomweb/studies/{study}/metadata`
- `GET /dicomweb/studies/{study}/series/{series}/metadata`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/metadata`

**Response Media Type**: `application/dicom+json`

#### 3.3.3 Retrieve Rendered

**Endpoints**:
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/rendered`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/frames/{frames}/rendered`

**Acceptable Media Types**:
| Media Type | Description |
|------------|-------------|
| `image/jpeg` | JPEG format (default, quality=90) |
| `image/png` | PNG format |

#### 3.3.4 Retrieve Thumbnail

**Endpoints**:
- `GET /dicomweb/studies/{study}/thumbnail`
- `GET /dicomweb/studies/{study}/series/{series}/thumbnail`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/thumbnail`
- `GET /dicomweb/studies/{study}/series/{series}/instances/{instance}/frames/{frames}/thumbnail`

**Query Parameters**:
| Parameter | Description |
|-----------|-------------|
| viewport | Size as `width,height` (default: 256,256) |

---

## 4. Media Types and Transfer Syntaxes

### 4.1 Supported Transfer Syntaxes

The following transfer syntaxes are explicitly supported for DIMSE negotiation and are parseable via DICOMweb:

| Transfer Syntax | UID | Description |
|-----------------|-----|-------------|
| Implicit VR Little Endian | 1.2.840.10008.1.2 | Default DICOM transfer syntax |
| Explicit VR Little Endian | 1.2.840.10008.1.2.1 | Recommended baseline |
| Explicit VR Big Endian | 1.2.840.10008.1.2.2 | Legacy big-endian |
| RLE Lossless | 1.2.840.10008.1.2.5 | Run-length encoding |
| JPEG Baseline (Process 1) | 1.2.840.10008.1.2.4.50 | Lossy 8-bit JPEG |
| JPEG Lossless (Process 14) | 1.2.840.10008.1.2.4.70 | Lossless JPEG |
| JPEG-LS Lossless | 1.2.840.10008.1.2.4.80 | JPEG-LS lossless |
| JPEG-LS Near-Lossless | 1.2.840.10008.1.2.4.81 | JPEG-LS lossy |
| JPEG 2000 Lossless | 1.2.840.10008.1.2.4.90 | JPEG 2000 lossless |
| JPEG 2000 | 1.2.840.10008.1.2.4.91 | JPEG 2000 lossy |
| HTJ2K Lossless | 1.2.840.10008.1.2.4.201 | High-Throughput JPEG 2000 lossless |
| HTJ2K Lossless RPCL | 1.2.840.10008.1.2.4.202 | HTJ2K with resolution progression |
| HTJ2K | 1.2.840.10008.1.2.4.203 | High-Throughput JPEG 2000 lossy |

### 4.2 Returned Transfer Syntaxes (WADO-RS)
Objects are returned in their original transfer syntax (no transcoding).

---

## 5. Character Sets

- **Request**: UTF-8 encoded JSON
- **Response**: `application/dicom+json` uses UTF-8 encoding
- **Stored DICOM**: Character set per SpecificCharacterSet (0008,0005) in dataset

---

## 6. Security

| Feature | Support |
|---------|---------|
| HTTP | Yes (default port 3000) |
| HTTPS/TLS | No |
| Authentication | No |
| Authorization | No |

---

## 7. Known Limitations

1. **No fuzzy matching**: `fuzzymatching` parameter is parsed but not implemented
2. **No transcoding**: WADO-RS returns objects in original transfer syntax
3. **Multi-frame rendered**: Returns only first frame when multiple frames requested
4. **No bulk data URIs**: Pixel data returned inline, not as bulk data references

---

## 8. Configuration

| Environment Variable | Default | Description |
|---------------------|---------|-------------|
| `HTTP_PORT` | 3000 | HTTP server port |
| `DICOM_PORT` | 11112 | DIMSE protocol port |
| `AE_TITLE` | DICOM_SCP | Application Entity title |
| `RESET_DB` | false | Delete and recreate database on startup |
