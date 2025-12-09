// dicom-server.ts
import { Database } from "bun:sqlite";

// Import dcmjs-dimse components
const dcmjsDimse = require("dcmjs-dimse");
const { Server, Scp, Transcoding } = dcmjsDimse;
const { CEchoResponse, CStoreResponse } = dcmjsDimse.responses;
const {
  Status,
  PresentationContextResult,
  RejectResult,
  RejectSource,
  RejectReason,
  TransferSyntax,
  SopClass,
  StorageClass,
} = dcmjsDimse.constants;

// ============================================
// DATABASE SETUP
// ============================================
// Delete existing database file to start fresh each time
import { unlinkSync, existsSync } from "fs";
const DB_PATH = "dicom.sqlite";
if (existsSync(DB_PATH)) {
  unlinkSync(DB_PATH);
  // Also remove WAL files if they exist
  if (existsSync(`${DB_PATH}-shm`)) unlinkSync(`${DB_PATH}-shm`);
  if (existsSync(`${DB_PATH}-wal`)) unlinkSync(`${DB_PATH}-wal`);
  console.log("Deleted existing database file");
}
const db = new Database(DB_PATH, { create: true });

// Enable WAL mode for better performance
db.run("PRAGMA journal_mode = WAL;");

// Create tables for DICOM metadata
db.run(`
  CREATE TABLE IF NOT EXISTS studies (
    study_instance_uid TEXT PRIMARY KEY,
    patient_id TEXT,
    patient_name TEXT,
    study_date TEXT,
    study_description TEXT,
    accession_number TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

db.run(`
  CREATE TABLE IF NOT EXISTS series (
    series_instance_uid TEXT PRIMARY KEY,
    study_instance_uid TEXT,
    modality TEXT,
    series_number INTEGER,
    series_description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (study_instance_uid) REFERENCES studies(study_instance_uid)
  )
`);

db.run(`
  CREATE TABLE IF NOT EXISTS instances (
    sop_instance_uid TEXT PRIMARY KEY,
    series_instance_uid TEXT,
    study_instance_uid TEXT,
    sop_class_uid TEXT,
    instance_number INTEGER,
    transfer_syntax_uid TEXT,
    file_path TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (series_instance_uid) REFERENCES series(series_instance_uid),
    FOREIGN KEY (study_instance_uid) REFERENCES studies(study_instance_uid)
  )
`);

// Create indexes for common queries
db.run(
  "CREATE INDEX IF NOT EXISTS idx_instances_study ON instances(study_instance_uid)"
);
db.run(
  "CREATE INDEX IF NOT EXISTS idx_instances_series ON instances(series_instance_uid)"
);
db.run(
  "CREATE INDEX IF NOT EXISTS idx_series_study ON series(study_instance_uid)"
);
db.run("CREATE INDEX IF NOT EXISTS idx_studies_patient ON studies(patient_id)");

// Prepared statements for inserts (upserts to handle duplicates)
const upsertStudy = db.prepare(`
  INSERT INTO studies (study_instance_uid, patient_id, patient_name, study_date, study_description, accession_number)
  VALUES ($studyUid, $patientId, $patientName, $studyDate, $studyDesc, $accession)
  ON CONFLICT(study_instance_uid) DO UPDATE SET
    patient_id = excluded.patient_id,
    patient_name = excluded.patient_name
`);

const upsertSeries = db.prepare(`
  INSERT INTO series (series_instance_uid, study_instance_uid, modality, series_number, series_description)
  VALUES ($seriesUid, $studyUid, $modality, $seriesNum, $seriesDesc)
  ON CONFLICT(series_instance_uid) DO NOTHING
`);

const upsertInstance = db.prepare(`
  INSERT INTO instances (sop_instance_uid, series_instance_uid, study_instance_uid, sop_class_uid, instance_number, transfer_syntax_uid, file_path)
  VALUES ($sopUid, $seriesUid, $studyUid, $sopClassUid, $instanceNum, $transferSyntaxUid, $filePath)
  ON CONFLICT(sop_instance_uid) DO NOTHING
`);

// Transaction for atomic inserts
const insertDicomMetadata = db.transaction(
  (metadata: {
    studyUid: string;
    seriesUid: string;
    sopUid: string;
    sopClassUid: string;
    patientId?: string;
    patientName?: string;
    studyDate?: string;
    studyDesc?: string;
    accession?: string;
    modality?: string;
    seriesNum?: number;
    seriesDesc?: string;
    instanceNum?: number;
    transferSyntaxUid?: string;
    filePath: string;
  }) => {
    upsertStudy.run({
      $studyUid: metadata.studyUid,
      $patientId: metadata.patientId || null,
      $patientName: metadata.patientName || null,
      $studyDate: metadata.studyDate || null,
      $studyDesc: metadata.studyDesc || null,
      $accession: metadata.accession || null,
    });

    upsertSeries.run({
      $seriesUid: metadata.seriesUid,
      $studyUid: metadata.studyUid,
      $modality: metadata.modality || null,
      $seriesNum: metadata.seriesNum || null,
      $seriesDesc: metadata.seriesDesc || null,
    });

    upsertInstance.run({
      $sopUid: metadata.sopUid,
      $seriesUid: metadata.seriesUid,
      $studyUid: metadata.studyUid,
      $sopClassUid: metadata.sopClassUid,
      $instanceNum: metadata.instanceNum || null,
      $transferSyntaxUid: metadata.transferSyntaxUid || null,
      $filePath: metadata.filePath,
    });
  }
);

// ============================================
// SUPPORTED TRANSFER SYNTAXES
// ============================================
const SUPPORTED_TRANSFER_SYNTAXES = [
  // Uncompressed
  TransferSyntax.ImplicitVRLittleEndian,
  TransferSyntax.ExplicitVRLittleEndian,
  TransferSyntax.ExplicitVRBigEndian,
  // Compressed (requires Transcoding.initializeAsync())
  TransferSyntax.RleLossless,
  TransferSyntax.JpegBaseline,
  TransferSyntax.JpegLossless,
  TransferSyntax.JpegLsLossless,
  TransferSyntax.JpegLsLossy,
  TransferSyntax.Jpeg2000Lossless,
  TransferSyntax.Jpeg2000Lossy,
  TransferSyntax.HtJpeg2000Lossless,
  TransferSyntax.HtJpeg2000LosslessRpcl,
  TransferSyntax.HtJpeg2000Lossy,
];

// ============================================
// SUPPORTED STORAGE CLASSES (SOP Classes)
// ============================================
const ACCEPTED_ABSTRACT_SYNTAXES = [
  // Verification
  SopClass.Verification,

  // CR/DX
  StorageClass.ComputedRadiographyImageStorage,
  StorageClass.DigitalXRayImageStorageForPresentation,
  StorageClass.DigitalXRayImageStorageForProcessing,
  StorageClass.DigitalMammographyXRayImageStorageForPresentation,
  StorageClass.DigitalMammographyXRayImageStorageForProcessing,
  StorageClass.DigitalIntraOralXRayImageStorageForPresentation,
  StorageClass.DigitalIntraOralXRayImageStorageForProcessing,

  // CT
  StorageClass.CtImageStorage,
  StorageClass.EnhancedCtImageStorage,
  StorageClass.LegacyConvertedEnhancedCtImageStorage,

  // MR
  StorageClass.MrImageStorage,
  StorageClass.EnhancedMrImageStorage,
  StorageClass.EnhancedMrColorImageStorage,
  StorageClass.LegacyConvertedEnhancedMrImageStorage,

  // Ultrasound
  StorageClass.UltrasoundImageStorage,
  StorageClass.UltrasoundMultiFrameImageStorage,
  StorageClass.EnhancedUsVolumeStorage,

  // Nuclear Medicine / PET
  StorageClass.NuclearMedicineImageStorage,
  StorageClass.PositronEmissionTomographyImageStorage,
  StorageClass.EnhancedPetImageStorage,
  StorageClass.LegacyConvertedEnhancedPetImageStorage,

  // Secondary Capture
  StorageClass.SecondaryCaptureImageStorage,
  StorageClass.MultiFrameGrayscaleByteSecondaryCaptureImageStorage,
  StorageClass.MultiFrameGrayscaleWordSecondaryCaptureImageStorage,
  StorageClass.MultiFrameTrueColorSecondaryCaptureImageStorage,
  StorageClass.MultiFrameSingleBitSecondaryCaptureImageStorage,

  // XA / XRF
  StorageClass.XRayAngiographicImageStorage,
  StorageClass.EnhancedXaImageStorage,
  StorageClass.XRayRadiofluoroscopicImageStorage,
  StorageClass.EnhancedXrfImageStorage,

  // RT
  StorageClass.RtImageStorage,
  StorageClass.RtDoseStorage,
  StorageClass.RtStructureSetStorage,
  StorageClass.RtPlanStorage,
  StorageClass.RtBeamsTreatmentRecordStorage,
  StorageClass.RtBrachyTreatmentRecordStorage,
  StorageClass.RtTreatmentSummaryRecordStorage,

  // VL (Visible Light)
  StorageClass.VlEndoscopicImageStorage,
  StorageClass.VlMicroscopicImageStorage,
  StorageClass.VlSlideCoordinatesMicroscopicImageStorage,
  StorageClass.VlPhotographicImageStorage,
  StorageClass.VlWholeSlideMicroscopyImageStorage,
  StorageClass.OphthalmicPhotography8BitImageStorage,
  StorageClass.OphthalmicPhotography16BitImageStorage,
  StorageClass.OphthalmicTomographyImageStorage,

  // Structured Reports
  StorageClass.BasicTextSrStorage,
  StorageClass.EnhancedSrStorage,
  StorageClass.ComprehensiveSrStorage,
  StorageClass.Comprehensive3dSrStorage,
  StorageClass.MammographyCadSrStorage,
  StorageClass.ChestCadSrStorage,
  StorageClass.XRayRadiationDoseSrStorage,

  // Presentation State
  StorageClass.GrayscaleSoftcopyPresentationStateStorage,
  StorageClass.ColorSoftcopyPresentationStateStorage,
  StorageClass.PseudoColorSoftcopyPresentationStateStorage,
  StorageClass.BlendingSoftcopyPresentationStateStorage,

  // Segmentation
  StorageClass.SegmentationStorage,
  StorageClass.SurfaceSegmentationStorage,

  // Other common types
  StorageClass.EncapsulatedPdfStorage,
  StorageClass.EncapsulatedCdaStorage,
  StorageClass.RawDataStorage,
  StorageClass.SpatialRegistrationStorage,
  StorageClass.SpatialFiducialsStorage,
  StorageClass.DeformableSpatialRegistrationStorage,

  // Key Object Selection
  StorageClass.KeyObjectSelectionDocumentStorage,
];

// ============================================
// DICOM SCP IMPLEMENTATION
// ============================================
const STORAGE_PATH = "./dicom-files";

// Ensure storage directory exists
await Bun.$`mkdir -p ${STORAGE_PATH}`;

// Initialize transcoding for compressed transfer syntaxes
console.log("Initializing transcoding codecs...");
await Transcoding.initializeAsync();
console.log("Transcoding codecs initialized");

class DicomScp extends Scp {
  association: any;

  constructor(socket: any, opts: any) {
    super(socket, opts);
    this.association = undefined;
  }

  // Handle incoming association requests
  associationRequested(association: any) {
    this.association = association;
    const callingAet = association.getCallingAeTitle();
    const calledAet = association.getCalledAeTitle();

    console.log(`Association requested: ${callingAet} -> ${calledAet}`);

    // Optional: Reject unknown calling AE titles
    // Uncomment and customize for production
    // const ALLOWED_AE_TITLES = ['STORESCU', 'PACS', 'SCANNER'];
    // if (!ALLOWED_AE_TITLES.includes(callingAet)) {
    //   console.log(`Rejected unknown AE title: ${callingAet}`);
    //   this.sendAssociationReject(
    //     RejectResult.Permanent,
    //     RejectSource.ServiceUser,
    //     RejectReason.CallingAeNotRecognized
    //   );
    //   return;
    // }

    // Set max PDU length
    this.association.setMaxPduLength(65536);

    // Accept presentation contexts
    const contexts = association.getPresentationContexts();
    contexts.forEach((c: any) => {
      const context = association.getPresentationContext(c.id);
      const abstractSyntax = context.getAbstractSyntaxUid();

      console.log(`  Context ${c.id}: Abstract Syntax = ${abstractSyntax}`);

      if (ACCEPTED_ABSTRACT_SYNTAXES.includes(abstractSyntax)) {
        const transferSyntaxes = context.getTransferSyntaxUids();
        console.log(
          `    Proposed Transfer Syntaxes: ${JSON.stringify(transferSyntaxes)}`
        );

        let accepted = false;
        for (const ts of transferSyntaxes) {
          const isSupported = SUPPORTED_TRANSFER_SYNTAXES.includes(ts);
          console.log(`    Checking TS ${ts}: supported=${isSupported}`);
          if (isSupported) {
            context.setResult(PresentationContextResult.Accept, ts);
            console.log(`    Accepted with TS: ${ts}`);
            accepted = true;
            break;
          }
        }

        if (!accepted) {
          console.log(`    Rejected: No supported transfer syntax`);
          context.setResult(
            PresentationContextResult.RejectTransferSyntaxesNotSupported
          );
        }
      } else {
        console.log(`    Rejected: Abstract syntax not supported`);
        context.setResult(
          PresentationContextResult.RejectAbstractSyntaxNotSupported
        );
      }
    });

    this.sendAssociationAccept();
    console.log("Association accepted");
  }

  // Handle C-ECHO requests
  cEchoRequest(request: any, callback: (response: any) => void) {
    console.log("C-ECHO request received");

    const response = CEchoResponse.fromRequest(request);
    response.setStatus(Status.Success);
    callback(response);
  }

  // Handle C-STORE requests
  cStoreRequest(request: any, callback: (response: any) => void) {
    const dataset = request.getDataset();

    // Extract DICOM UIDs (ensure they are strings)
    const studyUid = String(dataset.getElement("StudyInstanceUID") || "");
    const seriesUid = String(dataset.getElement("SeriesInstanceUID") || "");
    const sopUid = String(dataset.getElement("SOPInstanceUID") || "");
    const sopClassUid = String(dataset.getElement("SOPClassUID") || "");
    const transferSyntaxUid = dataset.getTransferSyntaxUid?.() || "unknown";

    console.log(`C-STORE request: SOP Instance UID = ${sopUid}`);
    console.log(`  Transfer Syntax: ${transferSyntaxUid}`);

    // Build file path: /storage/studyUid/seriesUid/sopUid.dcm
    const studyDir = `${STORAGE_PATH}/${studyUid}`;
    const seriesDir = `${studyDir}/${seriesUid}`;
    const filePath = `${seriesDir}/${sopUid}.dcm`;

    try {
      // Create directories synchronously
      Bun.spawnSync(["mkdir", "-p", seriesDir]);

      // Save DICOM file to disk using the dataset's toFile method
      dataset.toFile(filePath);

      // Extract metadata for database
      const metadata = {
        studyUid,
        seriesUid,
        sopUid,
        sopClassUid,
        patientId: safeGetString(dataset, "PatientID"),
        patientName: safeGetString(dataset, "PatientName"),
        studyDate: safeGetString(dataset, "StudyDate"),
        studyDesc: safeGetString(dataset, "StudyDescription"),
        accession: safeGetString(dataset, "AccessionNumber"),
        modality: safeGetString(dataset, "Modality"),
        seriesNum: safeGetInt(dataset, "SeriesNumber"),
        seriesDesc: safeGetString(dataset, "SeriesDescription"),
        instanceNum: safeGetInt(dataset, "InstanceNumber"),
        transferSyntaxUid,
        filePath,
      };

      // Insert into database
      insertDicomMetadata(metadata);

      console.log(`  Stored: ${filePath}`);

      const response = CStoreResponse.fromRequest(request);
      response.setStatus(Status.Success);
      callback(response);
    } catch (error) {
      console.error("Error storing DICOM:", error);

      const response = CStoreResponse.fromRequest(request);
      response.setStatus(Status.ProcessingFailure);
      callback(response);
    }
  }

  // Handle association release
  associationReleaseRequested() {
    console.log("Association released");
    this.sendAssociationReleaseResponse();
  }

  // Handle association abort
  abort(source: number, reason: number) {
    console.log(`Association aborted (source: ${source}, reason: ${reason})`);
  }
}

// Helper functions for safe data extraction
function safeGetString(dataset: any, tag: string): string | undefined {
  try {
    const val = dataset.getElement(tag);
    if (val === null || val === undefined) return undefined;
    if (typeof val === "string") return val || undefined;
    // Handle PersonName objects (e.g., { Alphabetic: "Doe^John" })
    if (typeof val === "object") {
      if (val.Alphabetic) return String(val.Alphabetic);
      return JSON.stringify(val);
    }
    return String(val) || undefined;
  } catch {
    return undefined;
  }
}

function safeGetInt(dataset: any, tag: string): number | undefined {
  try {
    const val = dataset.getElement(tag);
    if (typeof val === "number") return val;
    if (typeof val === "string") return parseInt(val, 10) || undefined;
    return undefined;
  } catch {
    return undefined;
  }
}

// ============================================
// START SERVERS
// ============================================
const DICOM_PORT = Number(process.env.DICOM_PORT) || 11112;
const HTTP_PORT = Number(process.env.HTTP_PORT) || 3000;
const AE_TITLE = process.env.AE_TITLE || "DICOM_SCP";

// Start DICOM server
const dicomServer = new Server(DicomScp);
dicomServer.on("networkError", (e: Error) => {
  console.error("DICOM network error:", e);
});
dicomServer.listen(DICOM_PORT);
console.log(
  `DICOM SCP (AE Title: ${AE_TITLE}) listening on port ${DICOM_PORT}`
);

// Start HTTP server for REST API access to the database
Bun.serve({
  port: HTTP_PORT,
  routes: {
    // Health check
    "/health": new Response("OK"),

    // Statistics
    "/api/stats": () => {
      const stats = {
        studies:
          (db.query("SELECT COUNT(*) as count FROM studies").get() as any)
            ?.count || 0,
        series:
          (db.query("SELECT COUNT(*) as count FROM series").get() as any)
            ?.count || 0,
        instances:
          (db.query("SELECT COUNT(*) as count FROM instances").get() as any)
            ?.count || 0,
      };
      return Response.json(stats);
    },

    // List all studies
    "/api/studies": (req) => {
      const url = new URL(req.url);
      const limit = Number(url.searchParams.get("limit")) || 100;
      const offset = Number(url.searchParams.get("offset")) || 0;

      const studies = db
        .query(
          `
        SELECT s.*, 
          (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
          (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
        FROM studies s
        ORDER BY s.created_at DESC
        LIMIT ? OFFSET ?
      `
        )
        .all(limit, offset);

      return Response.json(studies);
    },

    // Get a specific study
    "/api/studies/:studyUid": (req) => {
      const { studyUid } = req.params;
      const study = db
        .query(
          `
        SELECT s.*, 
          (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
          (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
        FROM studies s
        WHERE s.study_instance_uid = ?
      `
        )
        .get(studyUid);

      if (!study) {
        return Response.json({ error: "Study not found" }, { status: 404 });
      }
      return Response.json(study);
    },

    // List series for a study
    "/api/studies/:studyUid/series": (req) => {
      const { studyUid } = req.params;
      const series = db
        .query(
          `
        SELECT se.*, 
          (SELECT COUNT(*) FROM instances WHERE series_instance_uid = se.series_instance_uid) as instance_count
        FROM series se
        WHERE se.study_instance_uid = ?
        ORDER BY se.series_number ASC
      `
        )
        .all(studyUid);

      return Response.json(series);
    },

    // Get a specific series
    "/api/series/:seriesUid": (req) => {
      const { seriesUid } = req.params;
      const series = db
        .query(
          `
        SELECT se.*, 
          (SELECT COUNT(*) FROM instances WHERE series_instance_uid = se.series_instance_uid) as instance_count
        FROM series se
        WHERE se.series_instance_uid = ?
      `
        )
        .get(seriesUid);

      if (!series) {
        return Response.json({ error: "Series not found" }, { status: 404 });
      }
      return Response.json(series);
    },

    // List instances for a series
    "/api/series/:seriesUid/instances": (req) => {
      const { seriesUid } = req.params;
      const instances = db
        .query(
          `
        SELECT * FROM instances 
        WHERE series_instance_uid = ?
        ORDER BY instance_number ASC
      `
        )
        .all(seriesUid);

      return Response.json(instances);
    },

    // Get a specific instance
    "/api/instances/:sopUid": (req) => {
      const { sopUid } = req.params;
      const instance = db
        .query("SELECT * FROM instances WHERE sop_instance_uid = ?")
        .get(sopUid);

      if (!instance) {
        return Response.json({ error: "Instance not found" }, { status: 404 });
      }
      return Response.json(instance);
    },

    // Download a DICOM file
    "/api/instances/:sopUid/file": async (req) => {
      const { sopUid } = req.params;
      const instance = db
        .query("SELECT file_path FROM instances WHERE sop_instance_uid = ?")
        .get(sopUid) as any;

      if (!instance) {
        return Response.json({ error: "Instance not found" }, { status: 404 });
      }

      const file = Bun.file(instance.file_path);
      if (!(await file.exists())) {
        return Response.json(
          { error: "File not found on disk" },
          { status: 404 }
        );
      }

      return new Response(file, {
        headers: {
          "Content-Type": "application/dicom",
          "Content-Disposition": `attachment; filename="${sopUid}.dcm"`,
        },
      });
    },

    // Search studies by patient
    "/api/search/patients/:patientId/studies": (req) => {
      const { patientId } = req.params;
      const studies = db
        .query(
          `
        SELECT s.*, 
          (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
          (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
        FROM studies s
        WHERE s.patient_id = ?
        ORDER BY s.study_date DESC
      `
        )
        .all(patientId);

      return Response.json(studies);
    },
  },

  // Fallback for unmatched routes
  fetch(req) {
    return Response.json({ error: "Not found" }, { status: 404 });
  },
});

console.log(`HTTP API listening on port ${HTTP_PORT}`);
console.log(`\nServer ready. Test with:`);
console.log(`  echoscu -aec ${AE_TITLE} localhost ${DICOM_PORT}`);
console.log(
  `  storescu -aec ${AE_TITLE} localhost ${DICOM_PORT} /path/to/file.dcm`
);
console.log(`  curl http://localhost:${HTTP_PORT}/api/stats`);

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\nShutting down...");
  dicomServer.close();
  db.close();
  process.exit(0);
});
