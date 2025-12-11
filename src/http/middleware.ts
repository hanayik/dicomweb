// HTTP middleware utilities

// Uses 'any' for request type to accept handlers with various param shapes (contravariance)
// biome-ignore lint/suspicious/noExplicitAny: passthrough wrapper accepts any valid route handler
type RouteHandler = (req: any) => Response | Promise<Response>
type RouteConfig = Response | RouteHandler | { [method: string]: RouteHandler }

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept'
}

// Add CORS headers to a response
export function addCorsHeaders(response: Response): Response {
    const newResponse = new Response(response.body, response)
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
        newResponse.headers.set(key, value)
    }
    return newResponse
}

// OPTIONS preflight response
export function corsPreflightResponse(): Response {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
}

// Wrap a single handler to add CORS
function wrapHandler(handler: RouteHandler): RouteHandler {
    return async (req) => {
        const response = await handler(req)
        return addCorsHeaders(response)
    }
}

// Wrap entire routes object to add CORS headers to all responses
export function withCors(routes: Record<string, RouteConfig>): Record<string, RouteConfig> {
    const wrapped: Record<string, RouteConfig> = {}

    for (const [path, config] of Object.entries(routes)) {
        if (config instanceof Response) {
            // Static response - wrap it
            wrapped[path] = addCorsHeaders(config)
        } else if (typeof config === 'function') {
            // Single handler function
            wrapped[path] = wrapHandler(config)
        } else {
            // Method object { GET: fn, POST: fn }
            const methods: { [method: string]: RouteHandler } = { OPTIONS: corsPreflightResponse }
            for (const [method, handler] of Object.entries(config)) {
                methods[method] = wrapHandler(handler)
            }
            wrapped[path] = methods
        }
    }
    return wrapped
}
