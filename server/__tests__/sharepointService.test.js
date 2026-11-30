jest.mock('axios', () => ({
  post: jest.fn()
}));

const fs = require('fs');
const axios = require('axios');
const SharePointService = require('../services/sharepointService');

describe('SharePointService', () => {
  const savedEnv = { ...process.env };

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

  test('uploadToSharePoint envía imagen base64 a Power Automate y arma URL remota', async () => {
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

    delete process.env.SHAREPOINT_FQDN;
    axios.post.mockResolvedValueOnce({
      status: 200,
      data: { fileUrl: 'https://cdn.example.com/FOTO_4.jpg' }
    });
    const resDirect = await SharePointService.uploadToSharePoint('/tmp/d.jpg', 'FOTO_4.jpg');
    expect(resDirect.url).toBe('https://cdn.example.com/FOTO_4.jpg');
  });

  test('uploadToSharePoint retorna fallback local cuando Power Automate falla', async () => {
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('fake-img'));
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    process.env.POWERAUTOMATE_URL = 'https://flow.example.com/run';
    axios.post.mockRejectedValueOnce(new Error('Network down'));

    const res = await SharePointService.uploadToSharePoint('/tmp/e.jpg', 'FOTO_5.jpg');
    expect(res.success).toBe(false);
    expect(res.isRemote).toBe(false);
    expect(res.url).toBe('/uploads/FOTO_5.jpg');
  });

  test('cubre defaults de generateFileName, JSON inválido, archivoPath vacío y response.data null', async () => {
    expect(SharePointService.generateFileName()).toMatch(/^FOTO_CAM_CHOFER_DESCONOCIDO_SIN_CBTE_\d{14}\.jpg$/);
    expect(SharePointService.generateFileName('10', 'R-1', '.webp')).toMatch(/\.webp$/);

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
});
