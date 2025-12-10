// Main entry point - starts both DICOM and HTTP servers

// Build-time constant injected via --define
declare const BUILD_VERSION: string;

// IMPORTANT: Import wasm-loader first to set up shims before dcmjs-imaging loads
import "./wasm-loader";

import { db } from "./db";
import { initializeDicomServer } from "./dicom";
import { startHttpServer } from "./http";
import { initializeDecoder } from "./http/dicomweb";
import { AE_TITLE, DICOM_PORT, HTTP_PORT } from "./config";

console.log(`DICOMweb Server v${BUILD_VERSION}`);

// Initialize DICOM image decoder for rendered output
console.log("Initializing DICOM image decoder...");
await initializeDecoder();

// Initialize and start servers
const dicomServer = await initializeDicomServer();
const httpServer = startHttpServer();

console.log(`\nServer ready. Test with:`);
console.log(`  echoscu -aec ${AE_TITLE} localhost ${DICOM_PORT}`);
console.log(
  `  storescu -aec ${AE_TITLE} localhost ${DICOM_PORT} /path/to/file.dcm`
);
console.log(`\nDICOMweb endpoints:`);
console.log(`  curl http://localhost:${HTTP_PORT}/dicomweb/studies`);
console.log(`  curl http://localhost:${HTTP_PORT}/dicomweb/studies/{uid}/series`);

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\nShutting down...");
  dicomServer.close();
  db.close();
  process.exit(0);
});
