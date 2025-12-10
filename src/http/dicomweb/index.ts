// DICOMweb route aggregation

import { HTTP_PORT } from '../../config'
import { qidoRoutes } from './qido'
import { stowRoutes } from './stow'
import { wadoRoutes } from './wado'

// Export decoder initialization
export { initializeDecoder } from './wado/rendered'

// Helper to get base URL from request
export function getBaseUrl(req: Request): string {
    const url = new URL(req.url)
    // Use the request's host or fall back to localhost
    const host = req.headers.get('host') || `localhost:${HTTP_PORT}`
    const protocol = req.headers.get('x-forwarded-proto') || 'http'
    return `${protocol}://${host}/dicomweb`
}

// Health check for DICOMweb endpoints
function dicomwebHealth(): Response {
    return Response.json({
        status: 'ok',
        services: ['QIDO-RS', 'WADO-RS', 'STOW-RS']
    })
}

// DICOMweb routes object for Bun.serve
export const dicomwebRoutes = {
    // Health check
    '/dicomweb': {
        GET: dicomwebHealth
    },

    // QIDO-RS: Search
    '/dicomweb/studies': {
        GET: qidoRoutes.searchStudies,
        POST: stowRoutes.storeInstances
    },
    '/dicomweb/studies/:studyUID/series': {
        GET: qidoRoutes.searchSeries
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances': {
        GET: qidoRoutes.searchInstances
    },

    // WADO-RS: Retrieve Study
    '/dicomweb/studies/:studyUID': {
        GET: wadoRoutes.retrieveStudy,
        POST: stowRoutes.storeInstancesToStudy
    },

    // WADO-RS: Retrieve Series
    '/dicomweb/studies/:studyUID/series/:seriesUID': {
        GET: wadoRoutes.retrieveSeries
    },

    // WADO-RS: Retrieve Instance
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID': {
        GET: wadoRoutes.retrieveInstance
    },

    // WADO-RS: Retrieve Metadata
    '/dicomweb/studies/:studyUID/metadata': {
        GET: wadoRoutes.retrieveStudyMetadata
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/metadata': {
        GET: wadoRoutes.retrieveSeriesMetadata
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/metadata': {
        GET: wadoRoutes.retrieveInstanceMetadata
    },

    // WADO-RS: Rendered
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/rendered': {
        GET: wadoRoutes.renderInstance
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/frames/:frameList/rendered': {
        GET: wadoRoutes.renderFrames
    },

    // WADO-RS: Raw frames (pixel data)
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/frames/:frameList': {
        GET: wadoRoutes.rawFrames
    },

    // WADO-RS: Thumbnails
    '/dicomweb/studies/:studyUID/thumbnail': {
        GET: wadoRoutes.studyThumbnail
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/thumbnail': {
        GET: wadoRoutes.seriesThumbnail
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/thumbnail': {
        GET: wadoRoutes.instanceThumbnail
    },
    '/dicomweb/studies/:studyUID/series/:seriesUID/instances/:sopUID/frames/:frameList/thumbnail': {
        GET: wadoRoutes.frameThumbnail
    }
}

// Re-export individual route groups for flexibility
export { qidoRoutes, wadoRoutes, stowRoutes }
