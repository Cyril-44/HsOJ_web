# PDF.js generic viewer 6.3.289

Source: https://github.com/mozilla/pdf.js/releases/download/v6.3.289/pdfjs-6.3.289-dist.zip

Apache-2.0 license is included in LICENSE. Vendored files are the official web viewer, images and translations, without demo PDFs or source maps. Runtime, worker, fonts and decoders come from the pinned pdfjs-dist dependency through build/pdf-assets.ts. Update both together.

Local changes: viewer.css adds compact HsOJ controls; viewer.html permits HTTPS module imports for the configured CDN worker. The parent component disables PDF scripting, XFA, evaluation and persisted preferences before initialization, and supplies only an authenticated Blob URL. No auth tokens or backend file URLs reach the viewer.
