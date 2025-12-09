# DICOMweb Python Test Client

Python test script using `dicomweb-client` to test the DICOMweb server.

## Prerequisites

- [Pixi](https://pixi.sh) package manager
- DICOMweb server running on port 3000

## Installation

```bash
cd python
pixi install
```

## Running Tests

Make sure the DICOMweb server is running first:

```bash
# From the project root
bun run dev
```

Then run the test script:

```bash
cd python
pixi run python test_dicomweb.py
```

## What's Tested

The script tests all major DICOMweb endpoints:

### STOW-RS (Store)
- Store DICOM instances from `test-data/T1-brain/`

### QIDO-RS (Query)
- Search for studies
- Search for series within a study
- Search for instances within a series
- Search with filters (PatientID)
- Search with limit/offset pagination

### WADO-RS (Retrieve)
- Retrieve study metadata
- Retrieve series metadata
- Retrieve instance metadata
- Retrieve full DICOM instance (with data integrity verification)
- Retrieve full series (with data integrity verification for all 192 instances)
- Retrieve raw pixel frames
- Retrieve rendered instance (JPEG)
- Retrieve rendered frames (JPEG)
- Retrieve thumbnails

## Data Integrity Verification

The test script verifies that retrieved DICOM data matches the original source files by comparing:
- Key DICOM attributes (SOPInstanceUID, SeriesInstanceUID, StudyInstanceUID, PatientID, Modality, image dimensions, bit depth)
- Pixel data (byte-for-byte numpy array comparison)

This ensures the server correctly stores and retrieves DICOM data without corruption or modification.

## Output Files

The script saves rendered images to:
- `rendered_output.jpg` - Rendered DICOM instance
- `thumbnail_output.jpg` - Instance thumbnail

## Dependencies

Managed via `pixi.toml`:
- `dicomweb-client` - DICOMweb client library
- `pydicom` - DICOM file parsing
- `requests` - HTTP requests for thumbnail test
- `numpy` - Pixel data comparison
