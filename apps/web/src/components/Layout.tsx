import { NavLink, Outlet } from 'react-router-dom';

const links: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Inicio', end: true },
  { to: '/demo', label: 'Demo' },
  { to: '/dev', label: 'Dev' },
  { to: '/politicos', label: 'Políticos' },
  { to: '/proyectos', label: 'Proyectos de ley' },
  { to: '/chat', label: 'Chat' },
  { to: '/voz', label: 'Voz' },
  { to: '/redes', label: 'Redes' },
  { to: '/encuesta', label: 'Encuesta' },
  { to: '/sanity-check', label: 'Sanity' },
];

export function Layout() {
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand" end>
          VerIA
        </NavLink>
        <nav className="nav">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
