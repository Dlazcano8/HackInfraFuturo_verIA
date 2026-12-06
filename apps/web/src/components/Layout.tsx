import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';

const links: { to: string; label: string }[] = [
  { to: '/politicos', label: 'Políticos' },
  { to: '/proyectos', label: 'Proyectos de ley' },
  { to: '/voz', label: 'FactChecker' },
  { to: '/modelos', label: 'Modelos' },
];

const compactAt = 24;

export function Layout() {
  const [compact, setCompact] = useState(() => window.scrollY >= compactAt);

  useEffect(() => {
    let current = window.scrollY >= compactAt;
    const onScroll = () => {
      // Keep the compact state through the last pixels of an upward scroll.
      const next = current ? window.scrollY > 0 : window.scrollY >= compactAt;
      if (next === current) return;
      current = next;
      setCompact(next);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="shell">
      <header className={compact ? 'topbar is-compact' : 'topbar'}>
        <div className="topbar-inner">
          <NavLink to="/" className="brand" end>
            VerIA
          </NavLink>
          <span className="nav-sep" aria-hidden="true" />
          <nav className="nav" aria-label="Secciones">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
