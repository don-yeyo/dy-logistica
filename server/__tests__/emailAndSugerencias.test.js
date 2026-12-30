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
    process.env.ALLOW_DEV_MOCK_AUTH = 'false';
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

  test('sendDevolucionComprobanteEmail y sendMail bloquean BCC/CC en modo prueba', async () => {
    // Modo prueba: limpia cc/bcc, redirige a EMAIL_TEST_RECIPIENT e incluye aviso incluso si cliente no tiene email
    process.env.EMAIL_TEST_MODE = 'true';
    process.env.EMAIL_TEST_RECIPIENT = 'qa@donyeyo.com.ar';
    process.env.DEVOLUCIONES_EMAIL_BCC = 'control@donyeyo.com.ar';
    emailService.internalTransporter = { sendMail: mockPrimarySendMail };
    emailService.fallbackTransporter = { sendMail: mockFallbackSendMail };
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'dev-test-1' });

    const rTestWithMail = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 2140486, Hoja_de_ruta: '25952' },
      lugar: 'BULNES 1756',
      chofer: { nombre: 'Chofer 1', email: 'ch1@donyeyo.com.ar' },
      cliente: { id: 10, nombre: 'Cliente Demo', email: 'cliente@externo.com' },
      productos: [
        { Producto: 'Crema 1L', Cantidad: 3, Vencimiento: '2026-12-20', Motivo: 'Vencido', Tipo: 'Físico' },
        { id_producto: 22, Cantidad: 1, codigo_motivo_dif: 4, Tipo: 'Virtual' }
      ],
      fecha: '2026-11-30'
    });
    expect(rTestWithMail.sent).toBe(true);
    expect(rTestWithMail.simulatedTest).toBe(true);
    const sentArgs = mockPrimarySendMail.mock.calls[0][0];
    expect(sentArgs.to).toBe('qa@donyeyo.com.ar');
    expect(sentArgs.bcc).toBeUndefined();
    expect(sentArgs.cc).toBeUndefined();
    expect(sentArgs.html).toContain('BCC original');

    // Modo prueba cuando cliente NO tiene email: igualmente envía al EMAIL_TEST_RECIPIENT para validación
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'dev-test-2' });
    const rTestNoMail = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 2140486 },
      lugar: '',
      chofer: null,
      cliente: { id: 11, nombre: 'Sin Email', email: '' },
      productos: [{ Producto: 'Manteca', Cantidad: 2 }]
    });
    expect(rTestNoMail.sent).toBe(true);

    // Si EMAIL_TEST_MODE=true pero falta EMAIL_TEST_RECIPIENT (y usuarios SMTP vacíos), lanza error seguro
    process.env.EMAIL_TEST_MODE = 'true';
    process.env.EMAIL_TEST_RECIPIENT = '';
    process.env.ALERTA_SMTP_USER = '';
    process.env.SMTP_USER = '';
    await expect(emailService.sendMail({ to: 'a@b.com', subject: 'X', html: '<p>x</p>' })).rejects.toThrow(
      /EMAIL_TEST_RECIPIENT/i
    );

    // Modo producción: sin email se omite; con email envía directo + BCC
    process.env.EMAIL_TEST_MODE = 'false';
    const rSkip = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 2140486 },
      cliente: { id: 12, nombre: 'Omitido', email: '' },
      productos: []
    });
    expect(rSkip).toEqual(expect.objectContaining({ sent: false, skipped: true, reason: 'SIN_EMAIL' }));

    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'dev-prod-1' });
    const rProd = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 2140486, Hoja_de_ruta: '25952' },
      cliente: { id: 13, nombre: 'Cliente Prod', email: 'cliente@prod.com' },
      productos: [{ Producto: 'Yogur', Cantidad: 5, Motivo: 'Rotura', Tipo: 'Físico' }],
      bcc: 'auditoria@donyeyo.com.ar'
    });
    expect(rProd.sent).toBe(true);
    expect(rProd.simulatedTest).toBe(false);
    expect(mockPrimarySendMail.mock.calls[mockPrimarySendMail.mock.calls.length - 1][0]).toEqual(
      expect.objectContaining({
        to: 'cliente@prod.com',
        bcc: 'auditoria@donyeyo.com.ar'
      })
    );
  });

  test('sendInformeCierreEmail cubre cierre normal, corrección con diff, sin email responsable (solo BCC) y skip', async () => {
    process.env.EMAIL_TEST_MODE = 'false';
    process.env.INFORME_EMAIL_BCC = '';
    process.env.DEVOLUCIONES_EMAIL_BCC = '';
    emailService.internalTransporter = { sendMail: mockPrimarySendMail };
    emailService.fallbackTransporter = null;

    // Sin destinatario ni BCC -> skip
    const rSkip = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Op', email: '' },
      bcc: '',
      clientesInformes: []
    });
    expect(rSkip).toEqual(expect.objectContaining({ sent: false, skipped: true, reason: 'SIN_DESTINATARIOS' }));

    // Con destinatario + BCC y esCorreccion=true
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'c1' });
    const rCorr = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      chofer: { nombre: 'Chofer A', email: 'a@dy.com' },
      destinatario: { nombre: 'Operador', email: 'op@cliente.com' },
      bcc: 'logistica@donyeyo.com.ar',
      esCorreccion: true,
      cambiosResumen: ['Cajones devueltos 2 → 3'],
      clientesInformes: [
        {
          Id_cliente: 5,
          Cliente: 'CLI 5',
          retornables: { cajones_entregados: 4, cajones_devueltos: 3, pallets_entregados: 1, pallets_devueltos: 2 },
          novedades: [{ Tipo: 'DEVOLUCION', Motivo_diferencia: 'ROTO', Producto: 'Pan', Cantidad: 2, fecha_vencimiento: '2027-01-10' }],
          firmas: [
            { Nro_remito: 'R-1', Firmado_cliente: true, Firmado_distribuidor: true },
            { Nro_remito: 'R-2', Firmado_cliente: true, Firmado_distribuidor: false },
            { Nro_remito: 'R-3', Firmado_cliente: false, Firmado_distribuidor: true },
            { Nro_remito: 'R-4', Firmado_cliente: false, Firmado_distribuidor: false }
          ]
        }
      ]
    });
    expect(rCorr.sent).toBe(true);
    expect(mockPrimarySendMail.mock.calls[0][0].subject).toContain('[CORRECCIÓN]');

    // Sin email responsable -> envía solo a BCC sin error bloqueante
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'c2' });
    const rBccOnly = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Sin Mail', email: '' },
      bcc: 'bcc@donyeyo.com.ar',
      esCorreccion: true,
      cambiosResumen: [],
      clientesInformes: [{ Id_cliente: 6, Cliente: 'CLI 6', retornables: {}, novedades: [], firmas: [] }]
    });
    expect(rBccOnly.sent).toBe(true);
    expect(rBccOnly.sinEmailResponsable).toBe(true);
    expect(mockPrimarySendMail.mock.calls[1][0].to).toBe('bcc@donyeyo.com.ar');

    // Modo testing sin destinatario ni BCC + con EMAIL_TEST_RECIPIENT
    process.env.EMAIL_TEST_MODE = 'true';
    process.env.EMAIL_TEST_RECIPIENT = 'qa@donyeyo.com.ar';
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'c3' });
    const rTest = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 99 },
      lugar: '',
      chofer: { email: 'ch@dy.com' },
      destinatario: { email: 'op@c.com' },
      bcc: 'b@dy.com',
      clientesInformes: [{ Id_cliente: 7, novedades: [{ Productoid: 1, codigo_motivo_dif: 2, Cantidad: -1 }], firmas: [{ Firmado_cliente: true }] }]
    });
    expect(rTest.simulatedTest).toBe(true);
  });

  test('ALLOW_DEV_MOCK_AUTH=true bloquea envíos a clientes y remite solo a BCC', async () => {
    process.env.ALLOW_DEV_MOCK_AUTH = 'true';
    process.env.EMAIL_TEST_MODE = 'false';
    process.env.INFORME_EMAIL_BCC = '';
    process.env.DEVOLUCIONES_EMAIL_BCC = '';
    emailService.internalTransporter = { sendMail: mockPrimarySendMail };
    emailService.fallbackTransporter = null;

    // Sin BCC -> se omite envío sin tocar al cliente
    const skipInf = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Cliente Real', email: 'real@cliente.com' },
      bcc: '',
      clientesInformes: []
    });
    expect(skipInf).toEqual(expect.objectContaining({
      sent: false,
      skipped: true,
      reason: 'DEV_MOCK_SIN_BCC',
      suppressedClientEmails: true,
      to: []
    }));

    const skipDev = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      cliente: { nombre: 'Cliente Real', email: 'real@cliente.com' },
      productos: [],
      bcc: ''
    });
    expect(skipDev).toEqual(expect.objectContaining({
      sent: false,
      skipped: true,
      reason: 'DEV_MOCK_SIN_BCC',
      suppressedClientEmails: true,
      to: []
    }));

    // Con BCC -> envía solo a BCC, nunca al cliente real, con banner y prefijo [PRUEBA BCC]
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'dev-bcc-1' });
    const okInf = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Cliente Real', email: 'real@cliente.com' },
      bcc: 'bcc1@donyeyo.com.ar, bcc2@donyeyo.com.ar',
      clientesInformes: [{ Id_cliente: 1, Cliente: 'C1', retornables: {}, novedades: [], firmas: [] }]
    });
    expect(okInf).toEqual(expect.objectContaining({
      sent: true,
      suppressedClientEmails: true,
      to: [],
      bcc: ['bcc1@donyeyo.com.ar', 'bcc2@donyeyo.com.ar']
    }));
    const infMail = mockPrimarySendMail.mock.calls[0][0];
    expect(infMail.to).toBe('bcc1@donyeyo.com.ar, bcc2@donyeyo.com.ar');
    expect(infMail.bcc).toBeUndefined();
    expect(infMail.subject).toContain('[PRUEBA BCC]');
    expect(infMail.html).toContain('ALLOW_DEV_MOCK_AUTH=true');
    expect(infMail.html).toContain('real@cliente.com');

    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'dev-bcc-2' });
    const okDev = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      cliente: { nombre: 'Cliente Real', email: 'real@cliente.com' },
      productos: [{ Producto: 'Pan', Cantidad: 1 }],
      bcc: 'bcc@donyeyo.com.ar'
    });
    expect(okDev).toEqual(expect.objectContaining({
      sent: true,
      suppressedClientEmails: true,
      to: [],
      bcc: ['bcc@donyeyo.com.ar']
    }));
    const devMail = mockPrimarySendMail.mock.calls[1][0];
    expect(devMail.to).toBe('bcc@donyeyo.com.ar');
    expect(devMail.bcc).toBeUndefined();
    expect(devMail.subject).toContain('[PRUEBA BCC]');
    expect(devMail.html).toContain('real@cliente.com');
  });

  test('EMAIL_ONLY_BCC=true bloquea envíos a distribuidores/clientes y respeta todos los BCC incluso con EMAIL_TEST_MODE=true', async () => {
    process.env.ALLOW_DEV_MOCK_AUTH = 'false';
    process.env.EMAIL_ONLY_BCC = 'true';
    process.env.EMAIL_TEST_MODE = 'true';
    process.env.EMAIL_TEST_RECIPIENT = 'unico@donyeyo.com.ar';
    process.env.INFORME_EMAIL_BCC = '';
    process.env.DEVOLUCIONES_EMAIL_BCC = '';
    emailService.internalTransporter = { sendMail: mockPrimarySendMail };
    emailService.fallbackTransporter = null;

    // Informe con lista dinámica de BCC -> envía a TODOS los BCC, no al cliente ni pisa con EMAIL_TEST_RECIPIENT
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'only-bcc-1' });
    const infRes = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Distribuidor Real', email: 'dist@externo.com' },
      bcc: 'a@donyeyo.com.ar,b@donyeyo.com.ar,c@donyeyo.com.ar',
      clientesInformes: [{ Id_cliente: 1, Cliente: 'C1', retornables: {}, novedades: [], firmas: [] }]
    });
    expect(infRes).toEqual(expect.objectContaining({
      sent: true,
      suppressedClientEmails: true,
      simulatedTest: false,
      to: [],
      bcc: ['a@donyeyo.com.ar', 'b@donyeyo.com.ar', 'c@donyeyo.com.ar']
    }));
    const infCall = mockPrimarySendMail.mock.calls[0][0];
    expect(infCall.to).toBe('a@donyeyo.com.ar, b@donyeyo.com.ar, c@donyeyo.com.ar');
    expect(infCall.subject).toContain('[PRUEBA BCC]');
    expect(infCall.html).toContain('EMAIL_ONLY_BCC=true');
    expect(infCall.html).toContain('dist@externo.com');

    // Devolución con EMAIL_ONLY_BCC=true y EMAIL_TEST_MODE=false sin BCC -> omite envío
    process.env.EMAIL_TEST_MODE = 'false';
    const skipDev = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      cliente: { nombre: 'Distribuidor Real', email: 'dist@externo.com' },
      productos: [],
      bcc: ''
    });
    expect(skipDev).toEqual(expect.objectContaining({
      sent: false,
      skipped: true,
      reason: 'ONLY_BCC_SIN_DESTINATARIOS',
      suppressedClientEmails: true
    }));

    const skipInf = await emailService.sendInformeCierreEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      lugar: 'L1',
      destinatario: { nombre: 'Distribuidor Real', email: 'dist@externo.com' },
      bcc: '',
      clientesInformes: []
    });
    expect(skipInf).toEqual(expect.objectContaining({
      sent: false,
      skipped: true,
      reason: 'ONLY_BCC_SIN_DESTINATARIOS',
      suppressedClientEmails: true
    }));

    // Devolución con EMAIL_ONLY_BCC=true y BCC -> envía solo a BCC
    mockPrimarySendMail.mockResolvedValueOnce({ messageId: 'only-bcc-2' });
    const devRes = await emailService.sendDevolucionComprobanteEmail({
      hojaRuta: { Transaccionid: 1, Hoja_de_ruta: '25952' },
      cliente: { nombre: 'Distribuidor Real', email: 'dist@externo.com' },
      productos: [{ Producto: 'Leche', Cantidad: 2 }],
      bcc: 'x@donyeyo.com.ar, y@donyeyo.com.ar'
    });
    expect(devRes).toEqual(expect.objectContaining({
      sent: true,
      suppressedClientEmails: true,
      to: [],
      bcc: ['x@donyeyo.com.ar', 'y@donyeyo.com.ar']
    }));
    const devCall = mockPrimarySendMail.mock.calls[1][0];
    expect(devCall.to).toBe('x@donyeyo.com.ar, y@donyeyo.com.ar');
    expect(devCall.html).toContain('EMAIL_ONLY_BCC=true');
    delete process.env.EMAIL_ONLY_BCC;
  });
});
