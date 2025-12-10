// NIfTI web route aggregation

import { HTTP_PORT } from '../../config'
import { qidoRoutes } from './qido'
import { stowRoutes } from './stow'
import { wadoRoutes } from './wado'

// Helper to get base URL from request
export function getBaseUrl(req: Request): string {
    const url = new URL(req.url)
    const host = req.headers.get('host') || `localhost:${HTTP_PORT}`
    const protocol = req.headers.get('x-forwarded-proto') || 'http'
    return `${protocol}://${host}/niftiweb`
}

// Health check for NIfTI endpoints
function niftiwebHealth(): Response {
    return Response.json({
        status: 'ok',
        services: ['QIDO (Query)', 'WADO (Retrieve)', 'STOW (Store)'],
        description: 'NIfTI file management API'
    })
}

// NIfTI web routes object for Bun.serve
export const niftiwebRoutes = {
    // Health check
    '/niftiweb': {
        GET: niftiwebHealth
    },

    // QIDO: Search
    '/niftiweb/studies': {
        GET: qidoRoutes.searchStudies,
        POST: stowRoutes.storeNifti
    },
    '/niftiweb/studies/:studyUID/series': {
        GET: qidoRoutes.searchSeries
    },

    // WADO: Retrieve Study
    '/niftiweb/studies/:studyUID': {
        GET: wadoRoutes.retrieveStudy,
        POST: stowRoutes.storeNiftiToStudy
    },

    // WADO: Retrieve Series (NIfTI file)
    '/niftiweb/studies/:studyUID/series/:seriesUID': {
        GET: wadoRoutes.retrieveSeries
    },

    // WADO: Retrieve Metadata
    '/niftiweb/studies/:studyUID/metadata': {
        GET: wadoRoutes.retrieveStudyMetadata
    },
    '/niftiweb/studies/:studyUID/series/:seriesUID/metadata': {
        GET: wadoRoutes.retrieveSeriesMetadata
    },

    // WADO: Thumbnails
    '/niftiweb/studies/:studyUID/thumbnail': {
        GET: wadoRoutes.studyThumbnail
    },
    '/niftiweb/studies/:studyUID/series/:seriesUID/thumbnail': {
        GET: wadoRoutes.seriesThumbnail
    },

    // WADO: Rendered slices
    '/niftiweb/studies/:studyUID/series/:seriesUID/rendered': {
        GET: wadoRoutes.renderSeriesSlice
    }
}

// Re-export individual route groups for flexibility
export { qidoRoutes, wadoRoutes, stowRoutes }
