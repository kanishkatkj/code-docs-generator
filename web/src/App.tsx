import { useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { api, messageOf, type User } from './api.ts';
import { Home } from './Home.tsx';
import { ProjectPage } from './ProjectPage.tsx';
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
        {user && <span className="who">{user.name} <button onClick={signOut}>Sign out</button></span>}
      </header>
      {problem && <p className="problem page" role="alert">{problem}</p>}
      {user === null && <Welcome />}
      {user && (
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="*" element={<main className="page"><h1>Page not found</h1><p><Link to="/">Go to your projects</Link></p></main>} />
        </Routes>
      )}
    </>
  );
}
