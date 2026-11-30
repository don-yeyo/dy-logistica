const mockPrimarySendMail = jest.fn();
const mockFallbackSendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn((cfg) => {
    if (cfg.host === 'smtp.fallback.test') {
      return { sendMail: mockFallbackSendMail };
    }
    return { sendMail: mockPrimarySendMail };
  })
}));

jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const app = require('../app');
const { emailService, parseRecipientList } = require('../services/emailService');

describe('EmailService & SugerenciasController', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    mockPrimarySendMail.mockReset();
    mockFallbackSendMail.mockReset();
    process.env.SUGERENCIAS_EMAILS_DESTINO = 'sistemas@donyeyo.com.ar, gabrielt@donyeyo.com.ar;invalid';
    process.env.ALERTA_SMTP_HOST = 'smtp.primary.test';
    process.env.ALERTA_SMTP_PORT = '587';
    process.env.ALERTA_SMTP_USER = 'alertas@donyeyo.com.ar';
    process.env.ALERTA_SMTP_PASSWORD = 'secret';
    process.env.SMTP_HOST = 'smtp.fallback.test';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_USER = 'fallback@donyeyo.com.ar';
    process.env.SMTP_PASS = 'secret2';
    process.env.EMAIL_TEST_MODE = 'false';
    process.env.EMAIL_LOGO_URL = 'https://donyeyo.com.ar/logo.png';
    emailService.internalTransporter = null;
    emailService.fallbackTransporter = null;
    emailService.initTransporters();
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  test('parseRecipientList normaliza, filtra inválidos y deduplica', () => {
    expect(
      parseRecipientList('A@donyeyo.com.ar, b@donyeyo.com.ar;a@donyeyo.com.ar, mal_email')
    ).toEqual(['a@donyeyo.com.ar', 'b@donyeyo.com.ar']);
  });

  test('EmailService soporta modo testing, fallback y error sin SMTP configurado', async () => {
    process.env.EMAIL_TEST_MODE = 'true';
    process.env.EMAIL_TEST_RECIPIENT = 'qa@donyeyo.com.ar';
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'm1' });

    const testRes = await emailService.sendSugerenciaEmail({
      sugerenciaId: 10,
      usuario: { nombre: 'Juan <Chofer>', email: 'chofer@donyeyo.com.ar', rol: 'chofer' },
      categoria: 'UX_UI',
      modulo: 'Entregas',
      asunto: 'Mejorar botón <test>',
      mensaje: 'Línea 1\nLínea 2'
    });
    expect(testRes.simulatedTest).toBe(true);
    expect(mockPrimarySendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'qa@donyeyo.com.ar',
        subject: expect.stringContaining('[TESTING - Para: sistemas@donyeyo.com.ar, gabrielt@donyeyo.com.ar]')
      })
    );

    process.env.EMAIL_TEST_MODE = 'false';
    delete process.env.EMAIL_LOGO_URL;
    mockPrimarySendMail.mockRejectedValueOnce(new Error('Primary timeout'));
    mockFallbackSendMail.mockResolvedValueOnce({ messageId: 'm2' });

    const fbRes = await emailService.sendSugerenciaEmail({
      sugerenciaId: 11,
      usuario: { email: 'chofer@donyeyo.com.ar' },
      categoria: 'ERROR',
      asunto: 'Fallback ok',
      mensaje: 'Detalle de prueba'
    });
    expect(fbRes.simulatedTest).toBe(false);
    expect(mockFallbackSendMail).toHaveBeenCalledTimes(1);

    emailService.internalTransporter = null;
    emailService.fallbackTransporter = null;
    await expect(emailService.sendMail({ to: 'a@b.com', subject: 'x', html: 'y' })).rejects.toThrow(/SMTP/);
  });

  test('POST /api/sugerencias valida asunto, detalle y destinatarios env', async () => {
    const mockAuthUser = [{ id: 1, email: 'chofer@donyeyo.com.ar', nombre: 'Chofer', rol: 'chofer', activo: 1 }];

    pool.query.mockResolvedValueOnce([mockAuthUser]);
    const badAsunto = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ asunto: 'ab', mensaje: 'Detalle válido' });
    expect(badAsunto.status).toBe(400);

    pool.query.mockResolvedValueOnce([mockAuthUser]);
    const badMensaje = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ asunto: 'Asunto válido', mensaje: '123' });
    expect(badMensaje.status).toBe(400);

    process.env.SUGERENCIAS_EMAILS_DESTINO = '';
    pool.query.mockResolvedValueOnce([mockAuthUser]);
    const noDest = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ asunto: 'Asunto válido', mensaje: 'Mensaje suficientemente largo' });
    expect(noDest.status).toBe(500);
  });

  test('POST /api/sugerencias inserta en DB, envía correo (201) y maneja fallo SMTP (502) y error DB (500)', async () => {
    const mockAuthUser = [{ id: 1, email: 'chofer@donyeyo.com.ar', nombre: 'Chofer', rol: 'chofer', activo: 1 }];
    const conn = { query: jest.fn() };
    withAuditConnection.mockImplementation(async (_user, fn) => fn(conn));

    pool.query.mockResolvedValueOnce([mockAuthUser]);
    conn.query
      .mockResolvedValueOnce([{ insertId: 77 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'ok' });

    const okRes = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ categoria: 'OTRO', modulo: 'Remitos', asunto: 'Sugerencia OK', mensaje: 'Detalle completo' });
    expect(okRes.status).toBe(201);
    expect(okRes.body).toEqual(expect.objectContaining({ ok: true, id: 77, estado_envio: 'ENVIADO' }));

    pool.query.mockResolvedValueOnce([mockAuthUser]);
    conn.query
      .mockResolvedValueOnce([{ insertId: 78 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    mockPrimarySendMail.mockRejectedValueOnce(new Error('Auth failed'));
    mockFallbackSendMail.mockRejectedValueOnce(new Error('Auth failed 2'));

    const errMailRes = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ asunto: 'Fallo correo', mensaje: 'Detalle cuando falla SMTP' });
    expect(errMailRes.status).toBe(502);
    expect(errMailRes.body.id).toBe(78);

    pool.query.mockResolvedValueOnce([mockAuthUser]);
    withAuditConnection.mockRejectedValueOnce(new Error('DB insert crash'));
    const errDbRes = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'chofer@donyeyo.com.ar')
      .send({ asunto: 'Fallo DB', mensaje: 'Detalle cuando falla DB' });
    expect(errDbRes.status).toBe(500);
  });

  test('EmailService cubre SSL port 465, sin SMTP_FROM_NAME, sin EMAIL_LOGO_URL y POST con opcionales omitidos', async () => {
    process.env.ALERTA_SMTP_PORT = '465';
    process.env.ALERTA_SMTP_ENCRYPT = 'ssl';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    delete process.env.SMTP_FROM_NAME;
    delete process.env.EMAIL_LOGO_URL;

    emailService.initTransporters();
    const html = emailService.getLogoHeaderHtml();
    expect(html).not.toContain('<img');

    const minUser = [{ id: 2, email: 'min@donyeyo.com.ar', rol: 'chofer', activo: 1 }];
    const conn = { query: jest.fn().mockResolvedValueOnce([{ insertId: 90 }]).mockResolvedValueOnce([{ affectedRows: 1 }]) };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(conn));
    pool.query.mockResolvedValueOnce([minUser]);
    mockPrimarySendMail.mockRejectedValueOnce(new Error('p fail'));
    mockFallbackSendMail.mockResolvedValueOnce({ messageId: 'fb-ok' });

    const res = await request(app)
      .post('/api/sugerencias')
      .set('x-user-email', 'min@donyeyo.com.ar')
      .send({ asunto: 'Sugerencia mínima', mensaje: 'Texto suficiente para validar' });
    expect(res.status).toBe(201);
    expect(mockFallbackSendMail).toHaveBeenCalled();

    // Caso primary fails y NO hay fallback configurado
    emailService.fallbackTransporter = null;
    emailService.internalTransporter = { sendMail: mockPrimarySendMail };
    mockPrimarySendMail.mockRejectedValueOnce(new Error('only primary fail'));
    await expect(
      emailService.sendSugerenciaEmail({
        recipients: ['qa@donyeyo.com.ar'],
        asunto: 'Sin fallback',
        mensaje: 'Detalle'
      })
    ).rejects.toThrow('only primary fail');

    // Caso con sugerenciaId, usuario nulo y sin recipients explícitos (usa env var)
    process.env.SUGERENCIAS_EMAILS_DESTINO = 'qa@donyeyo.com.ar';
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'min-ok' });
    const okMin = await emailService.sendSugerenciaEmail({
      asunto: 'Min',
      mensaje: 'Linea 1\nLinea 2'
    });
    expect(okMin.info.messageId).toBe('min-ok');
  });
});
