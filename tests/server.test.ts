// Integration tests for DICOM server (both HTTP/DICOMweb and DIMSE protocols)
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { resolve } from "path";

const dcmjsDimse = require("dcmjs-dimse");
const { Client } = dcmjsDimse;
const { CEchoRequest, CStoreRequest } = dcmjsDimse.requests;
const { Status } = dcmjsDimse.constants;

const HTTP_PORT = 3000;
const DIMSE_PORT = 11112;
const BASE_URL = `http://localhost:${HTTP_PORT}`;
const DICOMWEB_URL = `${BASE_URL}/dicomweb`;
const NIFTIWEB_URL = `${BASE_URL}/niftiweb`;
const TEST_FILE = resolve(__dirname, "../test-data/T1-brain/0001.dcm");
const TEST_FILE_2 = resolve(__dirname, "../test-data/T1-brain/0002.dcm");
const TEST_DATA_DIR = resolve(__dirname, "../test-data/T1-brain");
const NIFTI_TEST_FILE = resolve(__dirname, "../test-data/nifti/T2_prostate.nii.gz");
const TOTAL_INSTANCES = 192; // Total number of DICOM files in the T1-brain study

let server: ReturnType<typeof Bun.spawn>;

// Store UIDs discovered during tests for subsequent queries
let studyUID: string;
let seriesUID: string;
let instanceUID: string;

// Store NIfTI UIDs discovered during tests
let niftiStudyUID: string;
let niftiSeriesUID: string;

beforeAll(async () => {
  // Start the server
  server = Bun.spawn(["bun", "run", "src/index.ts"], {
    cwd: resolve(__dirname, ".."),
    stdout: "pipe",
    stderr: "pipe",
  });

  // Wait for server to be ready (poll /health)
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // Server not ready yet
    }
    await Bun.sleep(100);
  }

  if (!ready) {
    throw new Error("Server failed to start");
  }
});

afterAll(() => {
  server.kill();
});

// Helper: Send C-ECHO request
function sendEcho(): Promise<number> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    const request = new CEchoRequest();

    request.on("response", (response: any) => {
      resolve(response.getStatus());
    });

    client.on("networkError", (e: Error) => reject(e));
    client.on("associationRejected", (result: any) =>
      reject(new Error(`Association rejected: ${JSON.stringify(result)}`))
    );

    client.addRequest(request);
    client.send("localhost", DIMSE_PORT, "TEST_SCU", "DICOM_SCP");
  });
}

// Helper: Send C-STORE request
function sendStore(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    const request = new CStoreRequest(filePath);

    request.on("response", (response: any) => {
      resolve(response.getStatus());
    });

    client.on("networkError", (e: Error) => reject(e));
    client.on("associationRejected", (result: any) =>
      reject(new Error(`Association rejected: ${JSON.stringify(result)}`))
    );

    client.addRequest(request);
    client.send("localhost", DIMSE_PORT, "TEST_SCU", "DICOM_SCP");
  });
}

// Helper: Build multipart DICOM request body for STOW-RS (single file)
async function buildMultipartBody(
  filePath: string
): Promise<{ body: Uint8Array; boundary: string }> {
  const boundary = `----DICOMwebBoundary${Date.now()}`;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];

  const fileData = await Bun.file(filePath).arrayBuffer();

  const header = [`--${boundary}`, "Content-Type: application/dicom", "", ""].join("\r\n");

  parts.push(encoder.encode(header));
  parts.push(new Uint8Array(fileData));
  parts.push(encoder.encode("\r\n"));
  parts.push(encoder.encode(`--${boundary}--\r\n`));

  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const body = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }

  return { body, boundary };
}

// Helper: Build multipart DICOM request body for STOW-RS (multiple files)
async function buildMultipartBodyFromFiles(
  filePaths: string[]
): Promise<{ body: Uint8Array; boundary: string }> {
  const boundary = `----DICOMwebBoundary${Date.now()}`;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];

  for (const filePath of filePaths) {
    const fileData = await Bun.file(filePath).arrayBuffer();
    const header = [`--${boundary}`, "Content-Type: application/dicom", "", ""].join("\r\n");

    parts.push(encoder.encode(header));
    parts.push(new Uint8Array(fileData));
    parts.push(encoder.encode("\r\n"));
  }

  parts.push(encoder.encode(`--${boundary}--\r\n`));

  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const body = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }

  return { body, boundary };
}

// Helper: Collect all DICOM files from a directory
async function collectDicomFiles(dirPath: string): Promise<string[]> {
  const { readdir } = await import("fs/promises");
  const entries = await readdir(dirPath);
  return entries
    .filter((name) => name.endsWith(".dcm") && !name.startsWith("."))
    .sort()
    .map((name) => resolve(dirPath, name));
}

// Helper: Parse multipart response and count parts
function countMultipartParts(data: ArrayBuffer, boundary: string): number {
  const bytes = new Uint8Array(data);
  const boundaryBytes = new TextEncoder().encode(`--${boundary}`);
  let count = 0;

  for (let i = 0; i <= bytes.length - boundaryBytes.length; i++) {
    let match = true;
    for (let j = 0; j < boundaryBytes.length; j++) {
      if (bytes[i + j] !== boundaryBytes[j]) {
        match = false;
        break;
      }
    }
    if (match) count++;
  }

  // Subtract 1 for the closing boundary (--boundary--)
  return Math.max(0, count - 1);
}

describe("DIMSE Protocol", () => {
  test("C-ECHO responds with success", async () => {
    const status = await sendEcho();
    expect(status).toBe(Status.Success);
  });

  test("C-STORE accepts DICOM file", async () => {
    const status = await sendStore(TEST_FILE);
    expect(status).toBe(Status.Success);
  });
});

describe("HTTP Health Check", () => {
  test("GET /health returns OK", async () => {
    const response = await fetch(`${BASE_URL}/health`);
    expect(response.ok).toBe(true);
  });

  test("GET /dicomweb returns services list", async () => {
    const response = await fetch(DICOMWEB_URL);
    expect(response.ok).toBe(true);
    const data = await response.json();
    expect(data.services).toBeDefined();
    expect(Array.isArray(data.services)).toBe(true);
  });
});

describe("STOW-RS", () => {
  test("POST /dicomweb/studies stores DICOM file", async () => {
    // Use a different file than the one stored via C-STORE
    const { body, boundary } = await buildMultipartBody(TEST_FILE_2);

    const response = await fetch(`${DICOMWEB_URL}/studies`, {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; type="application/dicom"; boundary=${boundary}`,
        Accept: "application/dicom+json",
      },
      body,
    });

    expect(response.ok).toBe(true);
    const result = await response.json();

    // Check for success sequence (ReferencedSOPSequence)
    const successSeq = result["00081199"]?.Value;
    expect(successSeq).toBeDefined();
    expect(successSeq.length).toBeGreaterThan(0);
  });
});

describe("QIDO-RS", () => {
  test("GET /dicomweb/studies returns studies", async () => {
    const response = await fetch(`${DICOMWEB_URL}/studies`, {
      headers: { Accept: "application/dicom+json" },
    });

    expect(response.ok).toBe(true);
    const studies = await response.json();
    expect(Array.isArray(studies)).toBe(true);
    expect(studies.length).toBeGreaterThan(0);

    // Extract Study UID for subsequent tests
    studyUID = studies[0]["0020000D"]?.Value?.[0];
    expect(studyUID).toBeDefined();
  });

  test("GET /dicomweb/studies/{studyUID}/series returns series", async () => {
    expect(studyUID).toBeDefined();

    const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}/series`, {
      headers: { Accept: "application/dicom+json" },
    });

    expect(response.ok).toBe(true);
    const series = await response.json();
    expect(Array.isArray(series)).toBe(true);
    expect(series.length).toBeGreaterThan(0);

    // Extract Series UID for subsequent tests
    seriesUID = series[0]["0020000E"]?.Value?.[0];
    expect(seriesUID).toBeDefined();
  });

  test("GET /dicomweb/studies/{studyUID}/series/{seriesUID}/instances returns instances", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances`,
      { headers: { Accept: "application/dicom+json" } }
    );

    expect(response.ok).toBe(true);
    const instances = await response.json();
    expect(Array.isArray(instances)).toBe(true);
    expect(instances.length).toBeGreaterThan(0);

    // Extract SOP Instance UID for subsequent tests
    instanceUID = instances[0]["00080018"]?.Value?.[0];
    expect(instanceUID).toBeDefined();
  });
});

describe("WADO-RS Metadata", () => {
  test("GET /dicomweb/studies/{studyUID}/metadata returns study metadata", async () => {
    expect(studyUID).toBeDefined();

    const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}/metadata`, {
      headers: { Accept: "application/dicom+json" },
    });

    expect(response.ok).toBe(true);
    const metadata = await response.json();
    expect(Array.isArray(metadata)).toBe(true);
    expect(metadata.length).toBeGreaterThan(0);
    expect(metadata[0]["0020000D"]).toBeDefined(); // Study Instance UID
  });

  test("GET /dicomweb/studies/{studyUID}/series/{seriesUID}/metadata returns series metadata", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/metadata`,
      { headers: { Accept: "application/dicom+json" } }
    );

    expect(response.ok).toBe(true);
    const metadata = await response.json();
    expect(Array.isArray(metadata)).toBe(true);
    expect(metadata.length).toBeGreaterThan(0);
    expect(metadata[0]["0020000E"]).toBeDefined(); // Series Instance UID
  });

  test("GET /dicomweb/studies/{studyUID}/series/{seriesUID}/instances/{instanceUID}/metadata returns instance metadata", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}/metadata`,
      { headers: { Accept: "application/dicom+json" } }
    );

    expect(response.ok).toBe(true);
    const metadata = await response.json();
    expect(Array.isArray(metadata)).toBe(true);
    expect(metadata.length).toBe(1);
    expect(metadata[0]["00080018"]).toBeDefined(); // SOP Instance UID
  });
});

describe("WADO-RS Retrieval", () => {
  test("GET /dicomweb/studies/{studyUID} retrieves study as multipart DICOM", async () => {
    expect(studyUID).toBeDefined();

    const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}`, {
      headers: { Accept: 'multipart/related; type="application/dicom"' },
    });

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("multipart/related");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET /dicomweb/studies/{studyUID}/series/{seriesUID} retrieves series as multipart DICOM", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}`,
      { headers: { Accept: 'multipart/related; type="application/dicom"' } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("multipart/related");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET /dicomweb/studies/{studyUID}/series/{seriesUID}/instances/{instanceUID} retrieves instance as DICOM", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}`,
      { headers: { Accept: 'multipart/related; type="application/dicom"' } }
    );

    expect(response.ok).toBe(true);
    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });
});

describe("WADO-RS Rendered Images", () => {
  test("GET /dicomweb/.../rendered returns JPEG image", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}/rendered`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("image/jpeg");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);

    // Verify JPEG magic bytes
    const bytes = new Uint8Array(data);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
  });

  test("GET /dicomweb/.../rendered returns PNG image", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}/rendered`,
      { headers: { Accept: "image/png" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("image/png");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);

    // Verify PNG magic bytes
    const bytes = new Uint8Array(data);
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50); // P
    expect(bytes[2]).toBe(0x4e); // N
    expect(bytes[3]).toBe(0x47); // G
  });
});

describe("Thumbnails", () => {
  test("GET study thumbnail returns image", async () => {
    expect(studyUID).toBeDefined();

    const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}/thumbnail`, {
      headers: { Accept: "image/jpeg" },
    });

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("image/");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET series thumbnail returns image", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/thumbnail`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("image/");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET instance thumbnail returns image", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}/thumbnail`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toContain("image/");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET thumbnail with viewport parameter resizes image", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();
    expect(instanceUID).toBeDefined();

    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances/${instanceUID}/thumbnail?viewport=64,64`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });
});

// Full study upload and retrieval tests
describe("Full Study Upload via STOW-RS", () => {
  test(
    "POST /dicomweb/studies uploads all 192 instances from T1-brain in single request",
    async () => {
      // Collect all DICOM files (excluding the 2 already uploaded)
      const allFiles = await collectDicomFiles(TEST_DATA_DIR);

      // Skip files 0001.dcm and 0002.dcm that were already uploaded
      const remainingFiles = allFiles.filter(
        (f) => !f.endsWith("0001.dcm") && !f.endsWith("0002.dcm")
      );

      expect(remainingFiles.length).toBe(TOTAL_INSTANCES - 2);

      // Upload all files in a single request (real-world usage)
      const { body, boundary } = await buildMultipartBodyFromFiles(remainingFiles);

      const response = await fetch(`${DICOMWEB_URL}/studies`, {
        method: "POST",
        headers: {
          "Content-Type": `multipart/related; type="application/dicom"; boundary=${boundary}`,
          Accept: "application/dicom+json",
        },
        body,
      });

      expect(response.ok).toBe(true);
      const result = await response.json();

      const successSeq = result["00081199"]?.Value || [];
      expect(successSeq.length).toBe(TOTAL_INSTANCES - 2);
    },
    { timeout: 60000 }
  );
});

describe("Full Study Query Verification", () => {
  test("QIDO-RS returns correct instance count after full upload", async () => {
    expect(studyUID).toBeDefined();
    expect(seriesUID).toBeDefined();

    // Query all instances in the series (QIDO-RS standard path)
    const response = await fetch(
      `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}/instances?limit=500`,
      { headers: { Accept: "application/dicom+json" } }
    );

    expect(response.ok).toBe(true);
    const instances = await response.json();
    expect(Array.isArray(instances)).toBe(true);
    expect(instances.length).toBe(TOTAL_INSTANCES);
  });

  test("Study metadata includes all instances", async () => {
    expect(studyUID).toBeDefined();

    const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}/metadata`, {
      headers: { Accept: "application/dicom+json" },
    });

    expect(response.ok).toBe(true);
    const metadata = await response.json();
    expect(Array.isArray(metadata)).toBe(true);
    expect(metadata.length).toBe(TOTAL_INSTANCES);
  });
});

describe("Full Study Retrieval via WADO-RS", () => {
  test(
    "GET /dicomweb/studies/{studyUID} retrieves all 192 instances",
    async () => {
      expect(studyUID).toBeDefined();

      const response = await fetch(`${DICOMWEB_URL}/studies/${studyUID}`, {
        headers: { Accept: 'multipart/related; type="application/dicom"' },
      });

      expect(response.ok).toBe(true);

      const contentType = response.headers.get("content-type") || "";
      expect(contentType).toContain("multipart/related");

      // Extract boundary from content-type
      const boundaryMatch = contentType.match(/boundary=([^;]+)/);
      expect(boundaryMatch).not.toBeNull();
      const boundary = boundaryMatch![1].replace(/^["']|["']$/g, "");

      const data = await response.arrayBuffer();
      expect(data.byteLength).toBeGreaterThan(0);

      // Count the number of parts in the multipart response
      const partCount = countMultipartParts(data, boundary);
      expect(partCount).toBe(TOTAL_INSTANCES);
    },
    { timeout: 60000 }
  );

  test(
    "GET /dicomweb/studies/{studyUID}/series/{seriesUID} retrieves all series instances",
    async () => {
      expect(studyUID).toBeDefined();
      expect(seriesUID).toBeDefined();

      const response = await fetch(
        `${DICOMWEB_URL}/studies/${studyUID}/series/${seriesUID}`,
        { headers: { Accept: 'multipart/related; type="application/dicom"' } }
      );

      expect(response.ok).toBe(true);

      const contentType = response.headers.get("content-type") || "";
      const boundaryMatch = contentType.match(/boundary=([^;]+)/);
      expect(boundaryMatch).not.toBeNull();
      const boundary = boundaryMatch![1].replace(/^["']|["']$/g, "");

      const data = await response.arrayBuffer();
      const partCount = countMultipartParts(data, boundary);

      // All instances belong to a single series in this dataset
      expect(partCount).toBe(TOTAL_INSTANCES);
    },
    { timeout: 60000 }
  );
});

// ============================================================================
// NIfTIweb Tests
// ============================================================================

describe("NIfTIweb Health Check", () => {
  test("GET /niftiweb returns services list", async () => {
    const response = await fetch(NIFTIWEB_URL);
    expect(response.ok).toBe(true);
    const data = await response.json();
    expect(data.status).toBe("ok");
    expect(data.services).toBeDefined();
    expect(Array.isArray(data.services)).toBe(true);
  });
});

describe("NIfTIweb STOW (Upload)", () => {
  test("POST /niftiweb/studies uploads NIfTI file with metadata", async () => {
    const fileData = await Bun.file(NIFTI_TEST_FILE).arrayBuffer();

    const formData = new FormData();
    formData.append(
      "metadata",
      JSON.stringify({
        patientId: "TEST_PAT_001",
        patientName: "Test^Patient",
        studyDescription: "Prostate MRI",
        modality: "MR",
        seriesDescription: "T2 Weighted",
        seriesNumber: 1,
      })
    );
    formData.append("file", new Blob([fileData]), "T2_prostate.nii.gz");

    const response = await fetch(`${NIFTIWEB_URL}/studies`, {
      method: "POST",
      body: formData,
    });

    expect(response.ok).toBe(true);
    const result = await response.json();

    expect(result.status).toBe("success");
    expect(result.studyUID).toBeDefined();
    expect(result.seriesUID).toBeDefined();
    expect(result.retrieveURL).toBeDefined();

    // Store UIDs for subsequent tests
    niftiStudyUID = result.studyUID;
    niftiSeriesUID = result.seriesUID;
  });

  test("POST /niftiweb/studies/{studyUID} uploads to existing study", async () => {
    expect(niftiStudyUID).toBeDefined();

    const fileData = await Bun.file(NIFTI_TEST_FILE).arrayBuffer();

    const formData = new FormData();
    formData.append(
      "metadata",
      JSON.stringify({
        seriesDescription: "T2 Weighted - Copy",
        seriesNumber: 2,
      })
    );
    formData.append("file", new Blob([fileData]), "T2_prostate_copy.nii.gz");

    const response = await fetch(`${NIFTIWEB_URL}/studies/${niftiStudyUID}`, {
      method: "POST",
      body: formData,
    });

    expect(response.ok).toBe(true);
    const result = await response.json();

    expect(result.status).toBe("success");
    expect(result.studyUID).toBe(niftiStudyUID);
    expect(result.seriesUID).toBeDefined();
    expect(result.seriesUID).not.toBe(niftiSeriesUID); // Should be a new series
  });
});

describe("NIfTIweb QIDO (Query)", () => {
  test("GET /niftiweb/studies returns studies", async () => {
    const response = await fetch(`${NIFTIWEB_URL}/studies`);

    expect(response.ok).toBe(true);
    const studies = await response.json();
    expect(Array.isArray(studies)).toBe(true);
    expect(studies.length).toBeGreaterThan(0);

    // Verify expected fields
    const study = studies[0];
    expect(study.studyUID).toBeDefined();
    expect(study.retrieveURL).toBeDefined();
  });

  test("GET /niftiweb/studies with filters returns filtered results", async () => {
    const response = await fetch(`${NIFTIWEB_URL}/studies?PatientID=TEST_PAT_001`);

    expect(response.ok).toBe(true);
    const studies = await response.json();
    expect(Array.isArray(studies)).toBe(true);
    expect(studies.length).toBeGreaterThan(0);
    expect(studies[0].patientId).toBe("TEST_PAT_001");
  });

  test("GET /niftiweb/studies/{studyUID}/series returns series", async () => {
    expect(niftiStudyUID).toBeDefined();

    const response = await fetch(`${NIFTIWEB_URL}/studies/${niftiStudyUID}/series`);

    expect(response.ok).toBe(true);
    const seriesList = await response.json();
    expect(Array.isArray(seriesList)).toBe(true);
    expect(seriesList.length).toBe(2); // We uploaded 2 series

    // Verify expected fields including NIfTI-specific ones
    const series = seriesList[0];
    expect(series.seriesUID).toBeDefined();
    expect(series.dimensions).toBeDefined();
    expect(series.dimensions.x).toBeGreaterThan(0);
    expect(series.dimensions.y).toBeGreaterThan(0);
    expect(series.dimensions.z).toBeGreaterThan(0);
    expect(series.voxelSize).toBeDefined();
    expect(series.datatype).toBeDefined();
    expect(series.datatypeName).toBeDefined();
  });
});

describe("NIfTIweb WADO Metadata", () => {
  test("GET /niftiweb/studies/{studyUID}/metadata returns study metadata", async () => {
    expect(niftiStudyUID).toBeDefined();

    const response = await fetch(`${NIFTIWEB_URL}/studies/${niftiStudyUID}/metadata`);

    expect(response.ok).toBe(true);
    const metadata = await response.json();

    expect(metadata.studyUID).toBe(niftiStudyUID);
    expect(metadata.patientId).toBe("TEST_PAT_001");
    expect(metadata.patientName).toBe("Test^Patient");
    expect(metadata.studyDescription).toBe("Prostate MRI");
    expect(metadata.seriesCount).toBe(2);
  });

  test("GET /niftiweb/studies/{studyUID}/series/{seriesUID}/metadata returns series metadata", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/metadata`
    );

    expect(response.ok).toBe(true);
    const metadata = await response.json();

    expect(metadata.seriesUID).toBe(niftiSeriesUID);
    expect(metadata.studyUID).toBe(niftiStudyUID);
    expect(metadata.modality).toBe("MR");
    expect(metadata.seriesDescription).toBe("T2 Weighted");
    expect(metadata.dimensions).toBeDefined();
    expect(metadata.voxelSize).toBeDefined();
    expect(metadata.isCompressed).toBe(true);
    expect(metadata.originalFilename).toBe("T2_prostate.nii.gz");
  });
});

describe("NIfTIweb WADO Retrieval", () => {
  test("GET /niftiweb/studies/{studyUID} returns list of series", async () => {
    expect(niftiStudyUID).toBeDefined();

    const response = await fetch(`${NIFTIWEB_URL}/studies/${niftiStudyUID}`);

    expect(response.ok).toBe(true);
    const data = await response.json();
    expect(Array.isArray(data)).toBe(true);
    expect(data.length).toBe(2);
    expect(data[0].seriesUID).toBeDefined();
    expect(data[0].downloadURL).toBeDefined();
  });

  test("GET /niftiweb/studies/{studyUID}/series/{seriesUID} downloads NIfTI file", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}`
    );

    expect(response.ok).toBe(true);

    const contentType = response.headers.get("content-type");
    expect(contentType).toBe("application/octet-stream");

    const contentDisposition = response.headers.get("content-disposition");
    expect(contentDisposition).toContain("attachment");
    expect(contentDisposition).toContain(".nii.gz");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);

    // Verify gzip magic bytes (1f 8b)
    const bytes = new Uint8Array(data);
    expect(bytes[0]).toBe(0x1f);
    expect(bytes[1]).toBe(0x8b);
  });

  test("GET non-existent study returns 404", async () => {
    const response = await fetch(`${NIFTIWEB_URL}/studies/non-existent-uid/metadata`);
    expect(response.status).toBe(404);
  });

  test("GET non-existent series returns 404", async () => {
    expect(niftiStudyUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/non-existent-uid/metadata`
    );
    expect(response.status).toBe(404);
  });
});

describe("NIfTIweb Thumbnails", () => {
  test("GET study thumbnail returns JPEG image", async () => {
    expect(niftiStudyUID).toBeDefined();

    const response = await fetch(`${NIFTIWEB_URL}/studies/${niftiStudyUID}/thumbnail`, {
      headers: { Accept: "image/jpeg" },
    });

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toBe("image/jpeg");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);

    // Verify JPEG magic bytes
    const bytes = new Uint8Array(data);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
  });

  test("GET series thumbnail returns JPEG image", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/thumbnail`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toBe("image/jpeg");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET thumbnail with viewport parameter resizes image", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/thumbnail?viewport=64,64`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET thumbnail as PNG returns PNG image", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/thumbnail`,
      { headers: { Accept: "image/png" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toBe("image/png");

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);

    // Verify PNG magic bytes
    const bytes = new Uint8Array(data);
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50); // P
    expect(bytes[2]).toBe(0x4e); // N
    expect(bytes[3]).toBe(0x47); // G
  });
});

describe("NIfTIweb Rendered Slices", () => {
  test("GET rendered slice returns image with default plane", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/rendered`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const contentType = response.headers.get("content-type");
    expect(contentType).toBe("image/jpeg");

    // Check custom headers
    const slicePlane = response.headers.get("x-slice-plane");
    expect(slicePlane).toBeDefined();
    expect(["axial", "coronal", "sagittal"]).toContain(slicePlane);

    const sliceIndex = response.headers.get("x-slice-index");
    expect(sliceIndex).toBeDefined();

    const sliceMax = response.headers.get("x-slice-max");
    expect(sliceMax).toBeDefined();

    const data = await response.arrayBuffer();
    expect(data.byteLength).toBeGreaterThan(0);
  });

  test("GET rendered slice with plane parameter", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/rendered?plane=axial`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const slicePlane = response.headers.get("x-slice-plane");
    expect(slicePlane).toBe("axial");
  });

  test("GET rendered slice with slice parameter", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/rendered?plane=axial&slice=5`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.ok).toBe(true);
    const sliceIndex = response.headers.get("x-slice-index");
    expect(sliceIndex).toBe("5");
  });

  test("GET rendered slice with invalid slice returns error", async () => {
    expect(niftiStudyUID).toBeDefined();
    expect(niftiSeriesUID).toBeDefined();

    const response = await fetch(
      `${NIFTIWEB_URL}/studies/${niftiStudyUID}/series/${niftiSeriesUID}/rendered?plane=axial&slice=9999`,
      { headers: { Accept: "image/jpeg" } }
    );

    expect(response.status).toBe(400);
    const error = await response.json();
    expect(error.error.code).toBe("INVALID_SLICE");
  });
});
