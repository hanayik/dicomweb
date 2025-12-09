# dicomweb-via-dimse-test

A DICOM SCP (Service Class Provider) server built with Bun and dcmjs-dimse. Receives DICOM images via DIMSE protocol and provides a REST API for querying stored data.

## Install

```bash
bun install
```

## Run

```bash
bun run dev
```

## Architecture

```
src/
├── index.ts          # Entry point
├── config.ts         # Environment configuration
├── db/               # SQLite database (studies, series, instances)
├── dicom/            # DIMSE protocol handling (C-ECHO, C-STORE)
└── http/             # REST API routes
```

## Usage

**DICOM Operations:**
```bash
# Test connectivity
echoscu -aec DICOM_SCP localhost 11112

# Send DICOM files
storescu -aec DICOM_SCP localhost 11112 /path/to/file.dcm
```

**REST API:**
```bash
# Server stats
curl http://localhost:3000/api/stats

# List studies
curl http://localhost:3000/api/studies

# Get study details
curl http://localhost:3000/api/studies/{studyUid}

# Download DICOM file
curl http://localhost:3000/api/instances/{sopUid}/file
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `DICOM_PORT` | 11112 | DIMSE listener port |
| `HTTP_PORT` | 3000 | REST API port |
| `AE_TITLE` | DICOM_SCP | Application Entity title |
