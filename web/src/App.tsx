import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api, messageOf, type User } from './api.ts';
import { AuthPage } from './AuthPage.tsx';
import { Home } from './Home.tsx';
import { ProjectPage } from './ProjectPage.tsx';
import { SharedPage } from './SharedPage.tsx';
import { Welcome } from './Welcome.tsx';

export function App() {
  const [user, setUser] = useState<User | null>();
  const [problem, setProblem] = useState('');

  useEffect(() => {
    api.me().then((u) => setUser(u ?? null), (err) => setProblem(messageOf(err)));
  }, []);

  async function signOut() {
    try {
      await api.logout();
      // A fresh start, so nothing from this person stays on the screen.
      location.assign('/');
    } catch (err) {
      setProblem(messageOf(err));
    }
  }

  return (
    <>
      <header className="top">
        <Link to="/" className="brand">Code docs</Link>
        {user && !user.guest && <span className="who"><span>{user.name}</span> <button onClick={signOut}>Log out</button></span>}
        {(user === null || user?.guest) && <nav className="who" aria-label="Account"><Link to="/login">Log in</Link> <Link to="/signup">Create account</Link></nav>}
      </header>
      {problem && <p className="problem page" role="alert">{problem}</p>}
      {user !== undefined && (
        <Routes>
          <Route path="/" element={user ? <Home user={user} onUser={setUser} /> : <Welcome onUser={setUser} />} />
          {(['login', 'signup'] as const).map((mode) => (
            <Route key={mode} path={`/${mode}`} element={user && !user.guest ? <Navigate to="/" replace /> : <AuthPage key={mode} mode={mode} guest={!!user} onUser={setUser} />} />
          ))}
          <Route path="/projects/:id" element={user ? <ProjectPage guest={user.guest} /> : <AuthPage mode="login" guest={false} onUser={setUser} />} />
          <Route path="/shared/:token" element={<SharedPage />} />
          <Route path="*" element={<main className="page"><h1>Page not found</h1><p><Link to="/">Go to your projects</Link></p></main>} />
        </Routes>
      )}
    </>
  );
}
