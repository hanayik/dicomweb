// NIfTI error handling utilities

export enum NiftiErrorCode {
  NOT_FOUND = "NOT_FOUND",
  INVALID_NIFTI = "INVALID_NIFTI",
  MISSING_FILE = "MISSING_FILE",
  INVALID_PARAMETER = "INVALID_PARAMETER",
  INVALID_SLICE = "INVALID_SLICE",
  PROCESSING_FAILURE = "PROCESSING_FAILURE",
  DUPLICATE_SERIES = "DUPLICATE_SERIES",
}

interface ErrorDetails {
  [key: string]: unknown;
}

function createErrorResponse(
  code: NiftiErrorCode,
  message: string,
  details?: ErrorDetails,
  status: number = 400
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(details && { details }),
      },
    },
    { status }
  );
}

export function notFoundError(
  resourceType: "study" | "series",
  uid: string
): Response {
  return createErrorResponse(
    NiftiErrorCode.NOT_FOUND,
    `${resourceType === "study" ? "Study" : "Series"} not found: ${uid}`,
    { [resourceType === "study" ? "studyUID" : "seriesUID"]: uid },
    404
  );
}

export function invalidNiftiError(reason: string): Response {
  return createErrorResponse(
    NiftiErrorCode.INVALID_NIFTI,
    "Invalid NIfTI file",
    { reason },
    400
  );
}

export function missingFileError(): Response {
  return createErrorResponse(
    NiftiErrorCode.MISSING_FILE,
    "No file provided in request",
    undefined,
    400
  );
}

export function invalidParameterError(
  param: string,
  value: string,
  reason: string
): Response {
  return createErrorResponse(
    NiftiErrorCode.INVALID_PARAMETER,
    `Invalid parameter: ${param}`,
    { parameter: param, value, reason },
    400
  );
}

export function invalidSliceError(
  plane: string,
  index: number,
  max: number
): Response {
  return createErrorResponse(
    NiftiErrorCode.INVALID_SLICE,
    `Slice index ${index} out of range for ${plane} plane (max: ${max - 1})`,
    { plane, requestedIndex: index, maxIndex: max - 1 },
    400
  );
}

export function processingError(reason: string): Response {
  return createErrorResponse(
    NiftiErrorCode.PROCESSING_FAILURE,
    "Failed to process request",
    { reason },
    500
  );
}

export function duplicateSeriesError(seriesUid: string): Response {
  return createErrorResponse(
    NiftiErrorCode.DUPLICATE_SERIES,
    `Series already exists: ${seriesUid}`,
    { seriesUID: seriesUid },
    409
  );
}
