jest.mock('axios', () => ({
  post: jest.fn(),
  get: jest.fn()
}));

const fs = require('fs');
const axios = require('axios');
const SharePointService = require('../services/sharepointService');

describe('SharePointService', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    SharePointService.resetGraphTokenCache();
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  test('generateFileName normaliza comprobante y legajo', () => {
    const name = SharePointService.generateFileName('32-355', 'R-0050/1234', 'png');
    expect(name).toMatch(/^FOTO_CAM_CHOFER_32-355_R-0050_1234_\d{14}\.png$/);
  });

  test('uploadToSharePoint conserva archivo local si está desactivado o es placeholder', async () => {
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'false';
    const res1 = await SharePointService.uploadToSharePoint('/tmp/a.jpg', 'FOTO_1.jpg');
    expect(res1.isRemote).toBe(false);
    expect(res1.url).toBe('/uploads/FOTO_1.jpg');

    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    process.env.POWERAUTOMATE_URL = 'https://prod-flow-placeholder';
    const res2 = await SharePointService.uploadToSharePoint('/tmp/b.jpg', 'FOTO_2.jpg');
    expect(res2.isRemote).toBe(false);
  });

  test('uploadToSharePoint envía { filename, imagebase64, use_ia: false } y arma URL remota', async () => {
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('fake-img'));
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    process.env.POWERAUTOMATE_URL = 'https://flow.example.com/run';
    process.env.SHAREPOINT_FQDN = 'https://donyeyo.sharepoint.com/';

    axios.post.mockResolvedValueOnce({
      status: 200,
      data: { resultado: '{"archivo":"/sites/log/FOTO_3.jpg"}' }
    });

    const res = await SharePointService.uploadToSharePoint('/tmp/c.jpg', 'FOTO_3.jpg');
    expect(res.success).toBe(true);
    expect(res.isRemote).toBe(true);
    expect(res.url).toBe('https://donyeyo.sharepoint.com/sites/log/FOTO_3.jpg');
    expect(res.remotePath).toBe('/sites/log/FOTO_3.jpg');
    expect(axios.post).toHaveBeenCalledWith(
      'https://flow.example.com/run',
      expect.objectContaining({
        filename: 'FOTO_3.jpg',
        imagebase64: Buffer.from('fake-img').toString('base64'),
        use_ia: false
      }),
      expect.objectContaining({ timeout: 45000 })
    );

    delete process.env.SHAREPOINT_FQDN;
    axios.post.mockResolvedValueOnce({
      status: 200,
      data: { fileUrl: 'https://cdn.example.com/FOTO_4.jpg' }
    });
    const resDirect = await SharePointService.uploadToSharePoint('/tmp/d.jpg', 'FOTO_4.jpg');
    expect(resDirect.url).toBe('https://cdn.example.com/FOTO_4.jpg');
  });

  test('uploadToSharePoint retorna fallback local cuando Power Automate falla (incluyendo TLS error y flag inseguro)', async () => {
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('fake-img'));
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    process.env.POWERAUTOMATE_URL = 'https://flow.example.com/run';

    const tlsErr = new Error('unable to verify the first certificate');
    tlsErr.code = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';
    axios.post.mockRejectedValueOnce(tlsErr);

    const res = await SharePointService.uploadToSharePoint('/tmp/e.jpg', 'FOTO_5.jpg');
    expect(res.success).toBe(false);
    expect(res.isRemote).toBe(false);
    expect(res.url).toBe('/uploads/FOTO_5.jpg');
    expect(res.errorCode).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');

    process.env.SHAREPOINT_ALLOW_INSECURE_TLS = 'true';
    axios.post.mockResolvedValueOnce({ status: 200, data: { url: '/Logistica/FOTO_5.jpg' } });
    const resInsecure = await SharePointService.uploadToSharePoint('/tmp/e.jpg', 'FOTO_5.jpg');
    expect(resInsecure.isRemote).toBe(true);
    expect(axios.post).toHaveBeenLastCalledWith(
      'https://flow.example.com/run',
      expect.any(Object),
      expect.objectContaining({ httpsAgent: expect.any(Object) })
    );
  });

  test('cubre defaults de generateFileName (foto y firma), JSON inválido, archivoPath vacío y response.data null', async () => {
    expect(SharePointService.generateFileName()).toMatch(/^FOTO_CAM_CHOFER_DESCONOCIDO_SIN_CBTE_\d{14}\.jpg$/);
    expect(SharePointService.generateFileName('10', 'R-1', '.webp')).toMatch(/\.webp$/);
    expect(SharePointService.generateFileName('10', 'R-1', '.png', 'FIRMA_CHOFER')).toMatch(
      /^FIRMA_CHOFER_10_R-1_\d{14}\.png$/
    );

    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('fake'));
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    process.env.POWERAUTOMATE_URL = 'https://flow.example.com/run';
    delete process.env.SHAREPOINT_FQDN;

    axios.post.mockResolvedValueOnce({ status: 200, data: { resultado: '{not-json' } });
    const rBadJson = await SharePointService.uploadToSharePoint('/tmp/f.jpg', 'F1.jpg');
    expect(rBadJson.url).toBe('{not-json');

    axios.post.mockResolvedValueOnce({ status: 200, data: { url: '' } });
    const rEmpty = await SharePointService.uploadToSharePoint('/tmp/g.jpg', 'F2.jpg');
    expect(rEmpty.url).toBe('SharePoint/F2.jpg');

    axios.post.mockResolvedValueOnce({ status: 200, data: null });
    const rNullData = await SharePointService.uploadToSharePoint('/tmp/h.jpg', 'F3.jpg');
    expect(rNullData.url).toBeNull();
  });

  test('parseSharePointLocation extrae sitio y carpeta desde sharing link y overrides env', () => {
    delete process.env.SHAREPOINT_SITE_HOSTNAME;
    delete process.env.SHAREPOINT_SITE_PATH;
    delete process.env.SHAREPOINT_FOLDER_PATH;

    const loc1 = SharePointService.parseSharePointLocation(
      'https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/FOTO_1.jpg',
      'FOTO_1.jpg'
    );
    expect(loc1).toEqual({
      hostname: 'donyeyosa416.sharepoint.com',
      sitePath: 'sites/Administracin',
      driveRelativePath: 'Logistica/FOTO_1.jpg'
    });

    process.env.SHAREPOINT_SITE_HOSTNAME = 'custom.sharepoint.com';
    process.env.SHAREPOINT_SITE_PATH = '/sites/Logistica/';
    process.env.SHAREPOINT_FOLDER_PATH = 'Evidencias';
    const loc2 = SharePointService.parseSharePointLocation(null, 'FOTO_2.webp');
    expect(loc2).toEqual({
      hostname: 'custom.sharepoint.com',
      sitePath: 'sites/Logistica',
      driveRelativePath: 'Evidencias/FOTO_2.webp'
    });

    // URL sin segmento /sites/ ni /teams/ + nombre simple con SHAREPOINT_FOLDER_PATH
    delete process.env.SHAREPOINT_SITE_HOSTNAME;
    delete process.env.SHAREPOINT_SITE_PATH;
    const loc3 = SharePointService.parseSharePointLocation(
      'https://plain.sharepoint.com/Logistica/FOTO_3.jpg',
      'FOTO_3.jpg'
    );
    expect(loc3.hostname).toBe('plain.sharepoint.com');
    expect(loc3.driveRelativePath).toBe('Logistica/FOTO_3.jpg');

    const loc4 = SharePointService.parseSharePointLocation('FOTO_4.jpg', 'FOTO_4.jpg');
    expect(loc4.driveRelativePath).toBe('Evidencias/FOTO_4.jpg');
  });

  test('downloadFromSharePoint soporta Power Automate (binario, JSON base64/$content, GET/POST) y fallback Microsoft Graph con caché de token', async () => {
    // 1. Vía POWERAUTOMATE_DOWNLOAD_URL (Buffer PNG, payload estricto { filename, path })
    process.env.POWERAUTOMATE_DOWNLOAD_URL = 'https://flow.example.com/download';
    delete process.env.POWERAUTOMATE_DOWNLOAD_METHOD;
    axios.post.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'image/png' },
      data: Buffer.from('png-bytes')
    });
    const paBin = await SharePointService.downloadFromSharePoint({
      sharepointUrl: 'https://donyeyo.sharepoint.com/sites/Adm/Documentos%20compartidos/Log/f.png',
      fileName: 'f.png'
    });
    expect(paBin.ok).toBe(true);
    expect(paBin.source).toBe('powerautomate');
    expect(paBin.contentType).toBe('image/png');
    expect(axios.post).toHaveBeenLastCalledWith(
      'https://flow.example.com/download',
      { filename: 'f.png', path: 'Log/f.png' },
      expect.any(Object)
    );

    // 2. Vía POWERAUTOMATE_DOWNLOAD_URL (JSON SharePoint conector $content / $content-type + imagebase64)
    axios.post.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'application/json' },
      data: Buffer.from(JSON.stringify({ '$content-type': 'image/jpeg', '$content': 'AQID' }))
    });
    const paSpConn = await SharePointService.downloadFromSharePoint({ fileName: 'sp.jpg' });
    expect(paSpConn.ok).toBe(true);
    expect(paSpConn.contentType).toBe('image/jpeg');

    // 2b. Vía POWERAUTOMATE_DOWNLOAD_METHOD=GET con query params
    process.env.POWERAUTOMATE_DOWNLOAD_METHOD = 'GET';
    axios.get.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'application/json' },
      data: Buffer.from(JSON.stringify({ imagebase64: 'data:image/webp;base64,UklGRg==' }))
    });
    const paJson = await SharePointService.downloadFromSharePoint({ fileName: 'f.webp' });
    expect(paJson.ok).toBe(true);
    expect(paJson.contentType).toBe('image/webp');
    expect(axios.get).toHaveBeenLastCalledWith(
      'https://flow.example.com/download',
      expect.objectContaining({ params: { filename: 'f.webp', path: 'f.webp' } })
    );

    // 3. Fallback a Graph cuando PA falla con response.data Buffer JSON
    process.env.POWERAUTOMATE_DOWNLOAD_METHOD = 'POST';
    axios.post.mockRejectedValueOnce({
      message: 'Request failed with status code 400',
      response: { status: 400, data: Buffer.from('{"error":{"code":"TriggerRequestMethodNotValid"}}') }
    });
    process.env.AZURE_AD_TENANT_ID = 'tenant-1';
    process.env.AZURE_AD_CLIENT_ID = 'client-1';
    process.env.AZURE_AD_CLIENT_SECRET = 'secret-val';
    process.env.SHAREPOINT_FQDN = 'https://donyeyo.sharepoint.com/:i:/r/sites/Administracin';
    axios.post.mockResolvedValueOnce({ data: { access_token: 'tok-graph', expires_in: 3600 } });
    axios.get.mockResolvedValueOnce({
      headers: { 'content-type': 'image/jpeg' },
      data: Buffer.from([0xff, 0xd8, 0xff])
    });

    const graphRes = await SharePointService.downloadFromSharePoint({
      sharepointUrl: 'https://donyeyo.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Log/g.jpg',
      fileName: 'g.jpg'
    });
    expect(graphRes.ok).toBe(true);
    expect(graphRes.source).toBe('graph');
    expect(axios.get).toHaveBeenCalledWith(
      'https://graph.microsoft.com/v1.0/sites/donyeyo.sharepoint.com:/sites/Administracin:/drive/root:/Log/g.jpg:/content',
      expect.objectContaining({ headers: { Authorization: 'Bearer tok-graph' } })
    );

    // Segunda llamada reutiliza caché de token sin pedir nuevo token OAuth2
    delete process.env.POWERAUTOMATE_DOWNLOAD_URL;
    axios.get.mockResolvedValueOnce({
      headers: {},
      data: Buffer.from([0xff, 0xd8, 0xff])
    });
    const graphCached = await SharePointService.downloadFromSharePoint({
      sharepointUrl: '/Documentos compartidos/Log/g2.jpg',
      fileName: 'g2.jpg'
    });
    expect(graphCached.ok).toBe(true);
    expect(axios.post).toHaveBeenCalledTimes(4);

    // Payloads edge-case: ArrayBuffer, vacío, objeto sin campos base64, null, Buffer con '{invalid-json', HTML/vacío
    axios.get.mockResolvedValueOnce({
      headers: { 'content-type': 'image/jpeg' },
      data: Uint8Array.from([1, 2, 3]).buffer
    });
    expect((await SharePointService.downloadFromSharePoint({ fileName: 'arr.jpg' })).ok).toBe(true);

    axios.get.mockResolvedValueOnce({
      headers: {},
      data: new ArrayBuffer(0)
    });
    expect((await SharePointService.downloadFromSharePoint({ fileName: 'emptyarr.jpg' })).ok).toBe(false);

    axios.get.mockResolvedValueOnce({
      headers: {},
      data: { sinImagen: true }
    });
    expect((await SharePointService.downloadFromSharePoint({ fileName: 'obj.jpg' })).ok).toBe(false);

    axios.get.mockResolvedValueOnce({
      headers: {},
      data: null
    });
    expect((await SharePointService.downloadFromSharePoint({ fileName: 'null.jpg' })).ok).toBe(false);

    axios.get.mockResolvedValueOnce({
      headers: {},
      data: Buffer.from('{bad-json-bytes')
    });
    expect((await SharePointService.downloadFromSharePoint({ fileName: 'raw.jpg' })).ok).toBe(true);

    axios.get.mockResolvedValueOnce({
      headers: {},
      data: Buffer.from('<!DOCTYPE html><html>error</html>')
    });
    const htmlErr = await SharePointService.downloadFromSharePoint({ fileName: 'html.jpg' });
    expect(htmlErr.ok).toBe(false);

    // Error Graph -> { ok: false }
    axios.get.mockRejectedValueOnce({
      message: 'Forbidden',
      response: { data: { error_description: 'Access denied' } }
    });
    const graphErr = await SharePointService.downloadFromSharePoint({
      sharepointUrl: 'https://donyeyo.sharepoint.com/sites/Administracin/Log/missing.jpg',
      fileName: 'missing.jpg'
    });
    expect(graphErr.ok).toBe(false);
    expect(graphErr.error).toContain('Access denied');

    // Token sin access_token -> captura error
    SharePointService.resetGraphTokenCache();
    axios.post.mockResolvedValueOnce({ data: {} });
    const noTok = await SharePointService.downloadFromSharePoint({
      sharepointUrl: 'https://donyeyo.sharepoint.com/sites/Adm/Log/notok.jpg',
      fileName: 'notok.jpg'
    });
    expect(noTok.ok).toBe(false);

    // Sin secreto Entra ID configurado -> { ok: false }
    SharePointService.resetGraphTokenCache();
    delete process.env.AZURE_AD_CLIENT_SECRET;
    const noCreds = await SharePointService.downloadFromSharePoint({
      sharepointUrl: 'https://donyeyo.sharepoint.com/sites/Adm/Log/x.jpg',
      fileName: 'x.jpg'
    });
    expect(noCreds.ok).toBe(false);

    // Sin hostname/sitePath -> { ok: false }
    delete process.env.SHAREPOINT_FQDN;
    const noSource = await SharePointService.downloadFromSharePoint({ fileName: 'x.jpg' });
    expect(noSource.ok).toBe(false);
  });

  test('deleteFromSharePoint omite sin URL y elimina/tolera error con POWERAUTOMATE_DELETE_URL', async () => {
    delete process.env.POWERAUTOMATE_DELETE_URL;
    const skipped = await SharePointService.deleteFromSharePoint({ fileName: 'f.jpg' });
    expect(skipped.skipped).toBe(true);

    process.env.POWERAUTOMATE_DELETE_URL = 'https://flow.example.com/delete';
    axios.post.mockResolvedValueOnce({ status: 200 });
    const okRes = await SharePointService.deleteFromSharePoint({
      fileName: 'f.jpg',
      sharepointUrl: 'https://donyeyo.sharepoint.com/sites/Adm/Log/f.jpg'
    });
    expect(okRes.ok).toBe(true);

    axios.post.mockRejectedValueOnce(new Error('timeout'));
    const failRes = await SharePointService.deleteFromSharePoint({ fileName: 'f2.jpg' });
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toContain('timeout');
    delete process.env.POWERAUTOMATE_DELETE_URL;
  });
});
