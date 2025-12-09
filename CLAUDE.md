# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A DICOM server built with Bun that supports both traditional DIMSE protocol and DICOMweb (REST) APIs. Receives DICOM images via C-STORE or STOW-RS and provides QIDO-RS/WADO-RS for querying and retrieval.

## Commands

```bash
bun install          # Install dependencies
bun run dev          # Start the server (DIMSE on port 11112, HTTP on port 3000)
bun test             # Run tests
```

## Architecture

**Dual Protocol Server**: The server runs two concurrent listeners:
- DIMSE SCP (port 11112): Traditional DICOM network protocol via `dcmjs-dimse`
- HTTP REST (port 3000): DICOMweb APIs using Bun's native server

**Data Flow**:
1. DICOM files arrive via C-STORE (DIMSE) or STOW-RS (HTTP)
2. Files are stored to disk at `./dicom-files/{studyUID}/{seriesUID}/{sopUID}.dcm`
3. Metadata is extracted and indexed in SQLite (`dicom.sqlite`)
4. Queries via QIDO-RS read from SQLite; retrievals via WADO-RS read from disk

**Key Dependencies**:
- `dcmjs-dimse`: DIMSE protocol implementation (C-ECHO, C-STORE handling)
- `dcmjs-imaging`: Pixel data decoding for rendered image output
- `dcmjs`: DICOM data parsing and manipulation
- `sharp`: Image format conversion (RGBA to JPEG/PNG)

**DICOMweb Services** (`src/http/dicomweb/`):
- `qido/`: Query service - searches SQLite, returns DICOM+JSON
- `wado/`: Retrieve service - returns DICOM files, metadata, or rendered images
- `stow/`: Store service - parses multipart DICOM, stores to disk/database

**Database**: SQLite via `bun:sqlite` with three tables (studies, series, instances). Database is preserved between server restarts by default. Set `RESET_DB=true` to delete and recreate the database on startup.

**Image Rendering**: `dcmjs-imaging.NativePixelDecoder` must be initialized at startup before any rendered output requests.

## Bun-Specific Patterns

- Use `bun:sqlite` not `better-sqlite3`
- Use `Bun.serve()` with `routes` object for HTTP
- Use `Bun.file()` for file reads
- Use `bun run scripts/<name>.ts` for CLI utilities

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DICOM_PORT` | 11112 | DIMSE listener port |
| `HTTP_PORT` | 3000 | REST API port |
| `AE_TITLE` | DICOM_SCP | Application Entity title |
| `RESET_DB` | false | Set to "true" to delete and recreate database on startup |
| `TEST_DB_PATH` | dicom.sqlite | Override database file path (used by tests) |
| `TEST_STORAGE_PATH` | ./dicom-files | Override DICOM storage directory (used by tests) |
| `TEST_NIFTI_STORAGE_PATH` | ./nifti-files | Override NIfTI storage directory (used by tests) |
