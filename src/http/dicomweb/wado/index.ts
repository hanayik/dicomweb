// WADO-RS route handlers

import { db } from "../../../db";
import type { InstanceRecord } from "../types";
import { CONTENT_TYPES } from "../constants";
import {
  notFoundError,
  unsupportedMediaTypeError,
  processingFailureError,
} from "../utils/errors";
import {
  negotiateWadoContentType,
  isRenderedRequest,
  getPreferredImageFormat,
  WADO_INSTANCE_TYPES,
  WADO_METADATA_TYPES,
  WADO_BULK_TYPES,
} from "../utils/content-negotiation";
import { createMultipartDicomResponse } from "../utils/multipart";
import { extractMetadata, extractMultipleMetadata } from "./metadata";
import {
  renderInstance,
  renderFrames,
  parseFrameList,
  isDecoderReady,
} from "./rendered";
import { thumbnailRoutes } from "./thumbnail";
import { getBaseUrl } from "../index";

// Get instance record from database
function getInstance(
  studyUID: string,
  seriesUID: string,
  sopUID: string
): InstanceRecord | null {
  return db
    .query(
      `SELECT * FROM instances
       WHERE study_instance_uid = ?
       AND series_instance_uid = ?
       AND sop_instance_uid = ?`
    )
    .get(studyUID, seriesUID, sopUID) as InstanceRecord | null;
}

// Get all instances for a study
function getStudyInstances(studyUID: string): InstanceRecord[] {
  return db
    .query(`SELECT * FROM instances WHERE study_instance_uid = ? ORDER BY series_instance_uid, instance_number`)
    .all(studyUID) as InstanceRecord[];
}

// Get all instances for a series
function getSeriesInstances(
  studyUID: string,
  seriesUID: string
): InstanceRecord[] {
  return db
    .query(
      `SELECT * FROM instances
       WHERE study_instance_uid = ? AND series_instance_uid = ?
       ORDER BY instance_number`
    )
    .all(studyUID, seriesUID) as InstanceRecord[];
}

// Retrieve entire study (all instances)
export async function retrieveStudy(
  req: Request & { params: { studyUID: string } }
): Promise<Response> {
  const { studyUID } = req.params;
  const baseUrl = getBaseUrl(req);

  // Check study exists
  const studyExists = db
    .query("SELECT 1 FROM studies WHERE study_instance_uid = ?")
    .get(studyUID);
  if (!studyExists) {
    return notFoundError("study", studyUID);
  }

  // Content negotiation
  const acceptHeader = req.headers.get("Accept");
  const contentType = negotiateWadoContentType(acceptHeader, WADO_BULK_TYPES);
  if (!contentType) {
    return unsupportedMediaTypeError(acceptHeader, WADO_BULK_TYPES);
  }

  const instances = getStudyInstances(studyUID);
  if (instances.length === 0) {
    return notFoundError("study", studyUID);
  }

  // Build multipart response
  const files = instances.map((inst) => ({
    path: inst.file_path,
    sopInstanceUID: inst.sop_instance_uid,
    studyUID: inst.study_instance_uid,
    seriesUID: inst.series_instance_uid,
  }));

  try {
    const { body, contentType: responseContentType } =
      await createMultipartDicomResponse(files, baseUrl);
    return new Response(body, {
      headers: { "Content-Type": responseContentType },
    });
  } catch (error) {
    console.error("Error creating multipart response:", error);
    return processingFailureError("Failed to retrieve study");
  }
}

// Retrieve entire series (all instances)
export async function retrieveSeries(
  req: Request & { params: { studyUID: string; seriesUID: string } }
): Promise<Response> {
  const { studyUID, seriesUID } = req.params;
  const baseUrl = getBaseUrl(req);

  // Check series exists
  const seriesExists = db
    .query(
      "SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?"
    )
    .get(seriesUID, studyUID);
  if (!seriesExists) {
    return notFoundError("series", seriesUID);
  }

  // Content negotiation
  const acceptHeader = req.headers.get("Accept");
  const contentType = negotiateWadoContentType(acceptHeader, WADO_BULK_TYPES);
  if (!contentType) {
    return unsupportedMediaTypeError(acceptHeader, WADO_BULK_TYPES);
  }

  const instances = getSeriesInstances(studyUID, seriesUID);
  if (instances.length === 0) {
    return notFoundError("series", seriesUID);
  }

  const files = instances.map((inst) => ({
    path: inst.file_path,
    sopInstanceUID: inst.sop_instance_uid,
    studyUID: inst.study_instance_uid,
    seriesUID: inst.series_instance_uid,
  }));

  try {
    const { body, contentType: responseContentType } =
      await createMultipartDicomResponse(files, baseUrl);
    return new Response(body, {
      headers: { "Content-Type": responseContentType },
    });
  } catch (error) {
    console.error("Error creating multipart response:", error);
    return processingFailureError("Failed to retrieve series");
  }
}

// Retrieve single instance
export async function retrieveInstance(
  req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }
): Promise<Response> {
  const { studyUID, seriesUID, sopUID } = req.params;
  const baseUrl = getBaseUrl(req);

  const instance = getInstance(studyUID, seriesUID, sopUID);
  if (!instance) {
    return notFoundError("instance", sopUID);
  }

  // Content negotiation
  const acceptHeader = req.headers.get("Accept");

  // Check for rendered image request
  if (isRenderedRequest(acceptHeader)) {
    return handleRenderedRequest(instance, acceptHeader);
  }

  const contentType = negotiateWadoContentType(acceptHeader, WADO_INSTANCE_TYPES);
  if (!contentType) {
    return unsupportedMediaTypeError(acceptHeader, WADO_INSTANCE_TYPES);
  }

  // Return metadata as JSON
  if (contentType === "application/dicom+json") {
    try {
      const metadata = await extractMetadata(instance.file_path);
      return Response.json([metadata], {
        headers: { "Content-Type": CONTENT_TYPES.DICOM_JSON },
      });
    } catch (error) {
      console.error("Error extracting metadata:", error);
      return processingFailureError("Failed to extract metadata");
    }
  }

  // Return DICOM file as multipart
  const files = [
    {
      path: instance.file_path,
      sopInstanceUID: instance.sop_instance_uid,
      studyUID: instance.study_instance_uid,
      seriesUID: instance.series_instance_uid,
    },
  ];

  try {
    const { body, contentType: responseContentType } =
      await createMultipartDicomResponse(files, baseUrl);
    return new Response(body, {
      headers: { "Content-Type": responseContentType },
    });
  } catch (error) {
    console.error("Error creating multipart response:", error);
    return processingFailureError("Failed to retrieve instance");
  }
}

// Retrieve instance metadata only
export async function retrieveInstanceMetadata(
  req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }
): Promise<Response> {
  const { studyUID, seriesUID, sopUID } = req.params;

  const instance = getInstance(studyUID, seriesUID, sopUID);
  if (!instance) {
    return notFoundError("instance", sopUID);
  }

  // Content negotiation
  const acceptHeader = req.headers.get("Accept");
  const contentType = negotiateWadoContentType(acceptHeader, WADO_METADATA_TYPES);
  if (!contentType) {
    return unsupportedMediaTypeError(acceptHeader, WADO_METADATA_TYPES);
  }

  try {
    const metadata = await extractMetadata(instance.file_path);
    return Response.json([metadata], {
      headers: { "Content-Type": CONTENT_TYPES.DICOM_JSON },
    });
  } catch (error) {
    console.error("Error extracting metadata:", error);
    return processingFailureError("Failed to extract metadata");
  }
}

// Retrieve study metadata
export async function retrieveStudyMetadata(
  req: Request & { params: { studyUID: string } }
): Promise<Response> {
  const { studyUID } = req.params;

  const studyExists = db
    .query("SELECT 1 FROM studies WHERE study_instance_uid = ?")
    .get(studyUID);
  if (!studyExists) {
    return notFoundError("study", studyUID);
  }

  const instances = getStudyInstances(studyUID);
  if (instances.length === 0) {
    return notFoundError("study", studyUID);
  }

  try {
    const filePaths = instances.map((i) => i.file_path);
    const metadata = await extractMultipleMetadata(filePaths);
    return Response.json(metadata, {
      headers: { "Content-Type": CONTENT_TYPES.DICOM_JSON },
    });
  } catch (error) {
    console.error("Error extracting metadata:", error);
    return processingFailureError("Failed to extract metadata");
  }
}

// Retrieve series metadata
export async function retrieveSeriesMetadata(
  req: Request & { params: { studyUID: string; seriesUID: string } }
): Promise<Response> {
  const { studyUID, seriesUID } = req.params;

  const seriesExists = db
    .query(
      "SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?"
    )
    .get(seriesUID, studyUID);
  if (!seriesExists) {
    return notFoundError("series", seriesUID);
  }

  const instances = getSeriesInstances(studyUID, seriesUID);
  if (instances.length === 0) {
    return notFoundError("series", seriesUID);
  }

  try {
    const filePaths = instances.map((i) => i.file_path);
    const metadata = await extractMultipleMetadata(filePaths);
    return Response.json(metadata, {
      headers: { "Content-Type": CONTENT_TYPES.DICOM_JSON },
    });
  } catch (error) {
    console.error("Error extracting metadata:", error);
    return processingFailureError("Failed to extract metadata");
  }
}

// Handle rendered image request
async function handleRenderedRequest(
  instance: InstanceRecord,
  acceptHeader: string | null
): Promise<Response> {
  if (!isDecoderReady()) {
    return processingFailureError("Image decoder not initialized");
  }

  const format = getPreferredImageFormat(acceptHeader) || "image/jpeg";

  try {
    const result = await renderInstance(instance.file_path, format);
    return new Response(result.data, {
      headers: {
        "Content-Type": result.contentType,
      },
    });
  } catch (error) {
    console.error("Error rendering image:", error);
    return processingFailureError("Failed to render image");
  }
}

// Render specific instance
export async function renderInstanceEndpoint(
  req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }
): Promise<Response> {
  const { studyUID, seriesUID, sopUID } = req.params;

  const instance = getInstance(studyUID, seriesUID, sopUID);
  if (!instance) {
    return notFoundError("instance", sopUID);
  }

  if (!isDecoderReady()) {
    return processingFailureError("Image decoder not initialized");
  }

  const acceptHeader = req.headers.get("Accept");
  const format = getPreferredImageFormat(acceptHeader) || "image/jpeg";

  try {
    const result = await renderInstance(instance.file_path, format);
    return new Response(result.data, {
      headers: {
        "Content-Type": result.contentType,
      },
    });
  } catch (error) {
    console.error("Error rendering image:", error);
    return processingFailureError("Failed to render image");
  }
}

// Render specific frames
export async function renderFramesEndpoint(
  req: Request & {
    params: { studyUID: string; seriesUID: string; sopUID: string; frameList: string };
  }
): Promise<Response> {
  const { studyUID, seriesUID, sopUID, frameList } = req.params;

  const instance = getInstance(studyUID, seriesUID, sopUID);
  if (!instance) {
    return notFoundError("instance", sopUID);
  }

  if (!isDecoderReady()) {
    return processingFailureError("Image decoder not initialized");
  }

  const frames = parseFrameList(frameList);
  if (frames.length === 0) {
    return processingFailureError("Invalid frame list");
  }

  const acceptHeader = req.headers.get("Accept");
  const format = getPreferredImageFormat(acceptHeader) || "image/jpeg";

  try {
    if (frames.length === 1) {
      // Single frame - return directly
      const result = await renderInstance(instance.file_path, format, frames[0] - 1);
      return new Response(result.data, {
        headers: {
          "Content-Type": result.contentType,
        },
      });
    } else {
      // Multiple frames - return multipart
      const results = await renderFrames(instance.file_path, frames, format);

      // Build simple multipart response for images
      const boundary = `----DICOMwebBoundary${Date.now()}`;
      const parts: string[] = [];

      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        parts.push(`--${boundary}`);
        parts.push(`Content-Type: ${result.contentType}`);
        parts.push(`Content-Location: frame=${frames[i]}`);
        parts.push("");
      }
      parts.push(`--${boundary}--`);

      // For simplicity, return first frame if multiple requested
      // Full implementation would need proper multipart binary handling
      const firstResult = results[0];
      return new Response(firstResult.data, {
        headers: {
          "Content-Type": firstResult.contentType,
        },
      });
    }
  } catch (error) {
    console.error("Error rendering frames:", error);
    return processingFailureError("Failed to render frames");
  }
}

// Export all WADO handlers
export const wadoRoutes = {
  retrieveStudy,
  retrieveSeries,
  retrieveInstance,
  retrieveInstanceMetadata,
  retrieveStudyMetadata,
  retrieveSeriesMetadata,
  renderInstance: renderInstanceEndpoint,
  renderFrames: renderFramesEndpoint,
  ...thumbnailRoutes,
};
