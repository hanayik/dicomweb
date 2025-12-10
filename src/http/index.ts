// HTTP server setup

import { HTTP_PORT } from '../config'
import { dicomwebRoutes } from './dicomweb'
import { niftiwebRoutes } from './niftiweb'

// Health check endpoint
const healthRoute = new Response('OK')

export function startHttpServer() {
    const server = Bun.serve({
        port: HTTP_PORT,
        routes: {
            '/health': healthRoute,
            ...dicomwebRoutes,
            ...niftiwebRoutes
        },
        // Fallback for unmatched routes
        fetch(req) {
            return Response.json({ error: 'Not found' }, { status: 404 })
        }
    })

    console.log(`HTTP API listening on port ${HTTP_PORT}`)
    console.log(`DICOMweb endpoints available at /dicomweb/*`)
    console.log(`NIfTIweb endpoints available at /niftiweb/*`)
    return server
}
