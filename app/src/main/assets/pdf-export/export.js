// Export action and font replies follow Zotero Android 5b1127f2.
const chunkSize = 384 * 1024;

async function get(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error('PDF export resource unavailable');
    return response;
}

async function exportPdf() {
    const [script, buf, annotations] = await Promise.all([
        get('worker.js').then(response => response.blob()),
        get('source.pdf').then(response => response.arrayBuffer()),
        get('annotations.json').then(response => response.json()),
    ]);
    // Load the engine through the page's scoped resources. This also works
    // on WebViews that do not send worker requests to WebViewClient.
    const url = URL.createObjectURL(script);
    let worker;
    try {
        worker = new Worker(url);
        return await new Promise((resolve, reject) => {
            worker.onerror = () => reject(new Error('PDF worker failed'));
            worker.onmessage = async ({ data: message }) => {
                if (message.responseID === 1) {
                    if (message.data?.buf) resolve(new Uint8Array(message.data.buf));
                    else reject(new Error('PDF writer could not export the document'));
                    return;
                }
                if (!message.id) return;
                let data = null;
                try {
                    const name = encodeURIComponent(message.data);
                    if (message.action === 'FetchBuiltInCMap') {
                        const response = await get('cmaps/' + name + '.bcmap');
                        data = { compressionType: 1, cMapData: await response.arrayBuffer() };
                    }
                    if (message.action === 'FetchStandardFontData') {
                        const response = await get('standard_fonts/' + name);
                        data = new Uint8Array(await response.arrayBuffer());
                    }
                }
                catch {
                    // The pinned worker handles unavailable optional fonts.
                }
                worker.postMessage({ responseID: message.id, data });
            };
            worker.postMessage({ id: 1, action: 'export', data: { buf, annotations } }, [buf]);
        });
    }
    finally {
        worker?.terminate();
        URL.revokeObjectURL(url);
    }
}

window.addEventListener('message', async event => {
    const port = event.ports[0];
    if (event.data !== 'export' || !port) return;
    try {
        const bytes = await exportPdf();
        let offset = 0;
        // Android requests each chunk after writing the previous one.
        // Keep only one encoded chunk in transit, even for large PDFs.
        port.onmessage = ({ data }) => {
            if (data !== 'next' || offset >= bytes.length) return;
            const end = Math.min(offset + chunkSize, bytes.length);
            let binary = '';
            while (offset < end) {
                const next = Math.min(offset + 0x8000, end);
                binary += String.fromCharCode(...bytes.subarray(offset, next));
                offset = next;
            }
            port.postMessage('chunk:' + btoa(binary));
            if (offset === bytes.length) port.close();
        };
        port.postMessage('size:' + bytes.length);
    }
    catch {
        port.postMessage('error');
    }
}, { once: true });
