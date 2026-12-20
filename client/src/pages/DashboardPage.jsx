import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Brand from '../components/Brand.jsx';
import FaqEditor from '../components/FaqEditor.jsx';
import HoursEditor from '../components/HoursEditor.jsx';
import MenuEditor from '../components/MenuEditor.jsx';
import PasswordEditor from '../components/PasswordEditor.jsx';
import TopQuestions from '../components/TopQuestions.jsx';
import { getToken, request, setToken } from '../api.js';

const TABS = [
  { key: 'menu', label: 'Menu' },
  { key: 'hours', label: 'Hours' },
  { key: 'faqs', label: 'Answers' },
  { key: 'questions', label: 'Questions' },
  { key: 'password', label: 'Password' },
];

export default function DashboardPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [overview, setOverview] = useState(null);
  const [tab, setTab] = useState('menu');
  const [toast, setToast] = useState('');

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => setToast(''), 2600);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      navigate('/owner/login', { replace: true });
      return;
    }
    request('/owner/me', { auth: true })
      .then(setSession)
      .catch((error) => {
        if (error.status === 401) {
          setToken(null);
          navigate('/owner/login', { replace: true });
        }
      });
    request('/owner/overview', { auth: true })
      .then(setOverview)
      .catch(() => {});
  }, [navigate]);

  async function signOut() {
    try {
      await request('/owner/logout', { method: 'POST', auth: true });
    } catch {
      // Signing out locally is enough even if the request fails.
    }
    setToken(null);
    navigate('/owner/login', { replace: true });
  }

  if (!session) {
    return (
      <div className="page page-centered">
        <p className="muted">Loading dashboard...</p>
      </div>
    );
  }

  return (
    <div className="dash">
      <aside className="dash-side">
        <Brand light />
        <p className="dash-restaurant">{session.restaurant.name}</p>

        <nav className="dash-nav">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`dash-tab ${tab === item.key ? 'is-active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="dash-side-foot">
          <Link to="/" className="side-link">
            View public page
          </Link>
          <button type="button" className="side-link" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="dash-main">
        <header className="dash-head">
          <div>
            <p className="eyebrow">Owner dashboard</p>
            <h1>{session.restaurant.name}</h1>
          </div>
          <p className="dash-note">
            Signed in as <strong>{session.owner.email}</strong>
          </p>
        </header>

        {tab === 'menu' && <MenuEditor notify={notify} />}
        {tab === 'hours' && <HoursEditor notify={notify} />}
        {tab === 'faqs' && <FaqEditor notify={notify} />}
        {tab === 'questions' && <TopQuestions overview={overview} />}
        {tab === 'password' && <PasswordEditor notify={notify} />}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
