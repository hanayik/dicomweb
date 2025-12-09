// Main entry point - starts both DICOM and HTTP servers

import { db } from "./db";
import { initializeDicomServer } from "./dicom";
import { startHttpServer } from "./http";
import { AE_TITLE, DICOM_PORT, HTTP_PORT } from "./config";

// Initialize and start servers
const dicomServer = await initializeDicomServer();
const httpServer = startHttpServer();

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
