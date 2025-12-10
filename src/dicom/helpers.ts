// Helper functions for safe DICOM data extraction

export function safeGetString(dataset: any, tag: string): string | undefined {
    try {
        const val = dataset.getElement(tag)
        if (val === null || val === undefined) return undefined
        if (typeof val === 'string') return val || undefined
        // Handle PersonName objects (e.g., { Alphabetic: "Doe^John" })
        if (typeof val === 'object') {
            if (val.Alphabetic) return String(val.Alphabetic)
            return JSON.stringify(val)
        }
        return String(val) || undefined
    } catch {
        return undefined
    }
}

export function safeGetInt(dataset: any, tag: string): number | undefined {
    try {
        const val = dataset.getElement(tag)
        if (typeof val === 'number') return val
        if (typeof val === 'string') return parseInt(val, 10) || undefined
        return undefined
    } catch {
        return undefined
    }
}
