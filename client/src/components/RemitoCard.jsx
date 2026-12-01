import React from 'react';
import {
  MapPin,
  Calendar,
  Camera,
  PenTool,
  CheckCircle2,
  AlertCircle,
  Clock,
  ChevronRight,
  History
} from 'lucide-react';

const STATUS_CONFIG = {
  PENDIENTE: {
    label: 'Pendiente',
    icon: Clock,
    className: 'PENDIENTE'
  },
  FIRMADO_CLIENTE: {
    label: 'Firmado (Cliente)',
    icon: CheckCircle2,
    className: 'FIRMADO_CLIENTE'
  },
  FIRMADO_INTERMEDIARIO: {
    label: 'Firmado (Distribuidor / Interm.)',
    icon: CheckCircle2,
    className: 'FIRMADO_INTERMEDIARIO'
  },
  FIRMADO_AMBOS: {
    label: 'Firmado (Ambos)',
    icon: CheckCircle2,
    className: 'FIRMADO_AMBOS'
  },
  NO_FIRMADO: {
    label: 'Sin Firma / Rechazado',
    icon: AlertCircle,
    className: 'NO_FIRMADO'
  }
};

export default function RemitoCard({ remito, onSelect }) {
  const statusInfo = STATUS_CONFIG[remito.estado_firma] || STATUS_CONFIG.PENDIENTE;
  const StatusIcon = statusInfo.icon;

  let formattedDate = remito.finne_Fecha || '';
  if (formattedDate.includes('T')) {
    formattedDate = formattedDate.split('T')[0];
  }

  return (
    <div
      className={`remito-card status-${statusInfo.className}`}
      onClick={() => onSelect(remito)}
    >
      <div className="card-header-row">
        <div>
          <div className="comprobante-code">{remito.finne_Comprobante || 'Sin Comprobante'}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', flexWrap: 'wrap' }}>
            <Calendar size={13} />
            <span>{formattedDate}</span>
            {remito.nro_hoja_ruta && (
              <>
                <span>•</span>
                <span style={{ fontWeight: 700, color: 'var(--dy-blue)' }}>HR: {remito.nro_hoja_ruta}</span>
              </>
            )}
            {remito.es_viaje_actual === false && (
              <span className="viaje-anterior-badge">
                <History size={11} />
                Viaje anterior
              </span>
            )}
          </div>
        </div>

        <div className={`status-badge ${statusInfo.className}`}>
          <StatusIcon size={14} />
          <span>{statusInfo.label}</span>
        </div>
      </div>

      <div className="cliente-info-row">
        <div className="cliente-name">
          {remito.finne_CodigoCliente ? `${remito.finne_CodigoCliente} - ` : ''}
          {remito.finne_Cliente || 'Cliente no especificado'}
        </div>
        <div className="cliente-address">
          <MapPin size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
          <span>{remito.finne_domicilio || 'Domicilio en hoja de ruta'}</span>
        </div>
      </div>

      <div className="remito-footer-meta">
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          {(remito.foto_sharepoint_url || remito.foto_url) && (
            <span style={{ color: '#059669', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
              <Camera size={14} /> Foto
            </span>
          )}
          {(remito.tiene_firma_digital ||
            remito.firma_preview_url ||
            remito.firma_sharepoint_url ||
            remito.firma_url ||
            remito.firma_digital_base64) && (
            <span style={{ color: '#0284c7', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
              <PenTool size={14} /> Firma Digital
            </span>
          )}
          {remito.firma_receptor_dni && (
            <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem', fontWeight: 600 }}>
              DNI: {remito.firma_receptor_dni}
            </span>
          )}
          {(remito.evidencias_count > 1 || (Array.isArray(remito.ejemplares) && remito.ejemplares.length > 1)) && (
            <span style={{ color: 'var(--dy-blue)', fontSize: '0.76rem', fontWeight: 700 }}>
              · {remito.evidencias_count || remito.ejemplares.length} evidencias
            </span>
          )}
        </div>
        <span style={{ color: 'var(--dy-blue)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '2px' }}>
          Controlar <ChevronRight size={15} />
        </span>
      </div>
    </div>
  );
}
