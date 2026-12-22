import React from 'react';
import { Home, MapPin, AlertCircle, Boxes, Camera } from 'lucide-react';

/**
 * Barra inferior operativa V2.0 de 5 pasos encadenados:
 * Inicio -> Lugares -> Novedades -> Retornables -> Firmas.
 */
export default function BottomNav({
  currentScreen,
  onNavigate,
  hasSelectedHojaRuta,
  hasSelectedLugar,
  dirtyModules = {}
}) {
  const navItems = [
    {
      id: 'hojas_ruta',
      label: 'Inicio',
      colorClass: 'mod-inicio',
      icon: <Home size={19} />,
      isActive: currentScreen === 'hojas_ruta',
      isEnabled: true
    },
    {
      id: 'lugares',
      label: 'Lugares',
      colorClass: 'mod-lugares',
      icon: <MapPin size={19} />,
      isActive: currentScreen === 'lugares',
      isEnabled: Boolean(hasSelectedHojaRuta)
    },
    {
      id: 'novedades',
      label: 'Novedades',
      colorClass: 'mod-devoluciones',
      icon: <AlertCircle size={19} />,
      isActive: currentScreen === 'novedades',
      isEnabled: Boolean(hasSelectedHojaRuta && hasSelectedLugar)
    },
    {
      id: 'retornables',
      label: 'Retorn.',
      colorClass: 'mod-cajones',
      icon: <Boxes size={19} />,
      isActive: currentScreen === 'retornables',
      isEnabled: Boolean(hasSelectedHojaRuta && hasSelectedLugar)
    },
    {
      id: 'firmas',
      label: 'Firmas',
      colorClass: 'mod-remitos',
      icon: <Camera size={19} />,
      isActive: currentScreen === 'firmas',
      isEnabled: Boolean(hasSelectedHojaRuta && hasSelectedLugar)
    }
  ];

  return (
    <nav className="bottom-nav glass">
      <div className="bottom-nav-inner bottom-nav-5">
        {navItems.map((item) => {
          const hasDirty = Boolean(dirtyModules[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              className={`bottom-nav-btn ${item.colorClass} ${item.isActive ? 'active' : ''} ${item.isEnabled ? 'ready' : 'needs-hr'}`}
              onClick={() => onNavigate(item.id)}
              title={hasDirty ? `${item.label} (cambios sin confirmar)` : item.label}
            >
              <div className={`nav-btn-circle ${item.isActive ? 'active' : ''}`}>
                {item.icon}
                {hasDirty && (
                  <span className="nav-dirty-dot" aria-label="Cambios sin confirmar" />
                )}
              </div>
              <span className={`nav-btn-label ${item.isActive ? 'active' : ''}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
