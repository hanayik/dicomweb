// echo-scu.ts - Test C-ECHO connectivity
const dcmjsDimse = require("dcmjs-dimse");
const { Client } = dcmjsDimse;
const { CEchoRequest } = dcmjsDimse.requests;
const { Status } = dcmjsDimse.constants;

const HOST = process.env.HOST || "localhost";
const PORT = Number(process.env.PORT) || 11112;
const CALLED_AET = process.env.CALLED_AET || "DICOM_SCP";
const CALLING_AET = process.env.CALLING_AET || "ECHO_SCU";

console.log(`Sending C-ECHO to ${HOST}:${PORT} (AET: ${CALLED_AET})...`);

const client = new Client();
const request = new CEchoRequest();

request.on("response", (response: any) => {
  if (response.getStatus() === Status.Success) {
    console.log("✓ C-ECHO successful! Server is responding.");
  } else {
    console.log(`✗ C-ECHO failed with status: ${response.getStatus()}`);
  }
});

client.on("networkError", (e: Error) => {
  console.error("✗ Network error:", e.message);
});

client.on("associationRejected", (result: any) => {
  console.error("✗ Association rejected:", result);
});

client.on("closed", () => {
  console.log("Connection closed.");
});

client.addRequest(request);
client.send(HOST, PORT, CALLING_AET, CALLED_AET);
