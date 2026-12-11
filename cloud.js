import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, doc, onSnapshot, setDoc, runTransaction } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: "AIzaSyBNRP8l3vtlhm7sat3O6aZAYQ0tSVhdgws",
  authDomain: "triplescience-1994e.firebaseapp.com",
  projectId: "triplescience-1994e",
  storageBucket: "triplescience-1994e.firebasestorage.app",
  messagingSenderId: "626322085722",
  appId: "1:626322085722:web:8cbcee5d0b11034e430563"
});
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });
const button = document.querySelector('#account-action');
const status = document.querySelector('#account-status');
const summary = document.querySelector('#account-summary');

let session;
let unsubscribe;
let data = {};
let ready = false;
let busy = false;
let pending = 0;
let message = '';
let subscriber = () => {};

function completed(group) {
  return Object.keys(data[group] || {}).filter(id => data[group][id] === true);
}

function hasRecorded(group, id) {
  return Object.hasOwn(data[group] || {}, id);
}

function render(updateProgress = true) {
  button.disabled = busy || pending > 0 || (!ready && !session);
  button.textContent = session ? 'Sign out' : 'Sign in with Google';
  const account = session && (session.email || 'Google account');
  status.textContent = account
    ? account + ' · ' + (pending ? 'Saving…' : message || 'Progress saved to your account')
    : message || (ready ? 'Guest mode · progress stays in this browser' : 'Checking sign-in…');
  if (summary) {
    summary.hidden = !session || !ready;
    summary.textContent = summary.hidden ? '' :
      completed('topics').length + ' topics completed · ' + completed('videos').length + ' videos marked watched';
  }
  if (updateProgress) subscriber(session ? { completed, ready, hasRecorded } : null);
}

onAuthStateChanged(auth, user => {
  unsubscribe?.();
  session = user;
  ready = !user;
  data = {};
  message = user ? 'Loading cloud progress…' : '';
  render();
  if (!user) return;
  unsubscribe = onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, snapshot => {
    if (session !== user) return;
    if (!ready && snapshot.metadata.fromCache) return;
    ready = true;
    data = snapshot.data() || {};
    if (!message.startsWith('Could not')) {
      message = snapshot.metadata.fromCache ? 'Offline · changes sync when connected' : '';
    }
    render();
  }, () => {
    if (session !== user) return;
    ready = false;
    message = 'Could not load cloud progress. Reload to retry.';
    render();
  });
}, () => {
  ready = true;
  message = 'Could not check sign-in. Reload to retry.';
  render();
});

button.addEventListener('click', async () => {
  busy = true;
  message = session ? 'Signing out…' : 'Opening Google sign-in…';
  render();
  try {
    if (session) await signOut(auth);
    else await signInWithPopup(auth, provider);
  } catch (error) {
    message = error.code === 'auth/popup-blocked' ? 'Allow pop-ups for this site and try again.'
      : error.code === 'auth/popup-closed-by-user' ? 'Sign-in cancelled.'
      : 'Could not change sign-in. Try again.';
  } finally {
    busy = false;
    render();
  }
});

window.addEventListener('beforeunload', event => {
  if (!pending) return;
  event.preventDefault();
  event.returnValue = true;
});

export function watchProgress(callback) {
  subscriber = callback;
  render();
}

async function writeProgress(write) {
  const user = session;
  if (!user || !ready || auth.currentUser !== user) return false;
  const ref = doc(db, 'users', user.uid);
  pending++;
  message = '';
  render(false);
  try {
    await write(ref, user);
    return true;
  } catch {
    if (session === user) message = 'Could not save progress. Try again.';
    return false;
  } finally {
    pending--;
    render();
  }
}

export function saveProgress(group, id, checked) {
  return writeProgress(ref => setDoc(ref, { [group]: { [id]: checked } }, { merge: true }));
}

export function importProgress(group, ids) {
  return writeProgress((ref, user) => runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (auth.currentUser !== user) throw new Error('Account changed');
    const existing = snapshot.data()?.[group] || {};
    const additions = Object.fromEntries(ids.filter(id => !Object.hasOwn(existing, id)).map(id => [id, true]));
    if (Object.keys(additions).length) transaction.set(ref, { [group]: additions }, { merge: true });
  }));
}
