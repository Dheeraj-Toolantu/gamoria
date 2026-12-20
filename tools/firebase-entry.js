// The parts of the Firebase JS SDK the site uses, bundled into public/vendor/firebase.js
// by `npm run build:vendor`, so the site has no build step of its own.
export { initializeApp } from 'firebase/app';
export {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, linkWithCredential, EmailAuthProvider, connectAuthEmulator, browserLocalPersistence, setPersistence,
} from 'firebase/auth';
export {
  getFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc,
  query, where, orderBy, limit, startAt, endAt, onSnapshot, runTransaction, writeBatch, serverTimestamp, increment,
  getCountFromServer, Timestamp,
} from 'firebase/firestore';
export {
  getDatabase, connectDatabaseEmulator, ref, set, update, remove, push, onValue, onChildAdded, onDisconnect,
  serverTimestamp as rtdbTimestamp, query as rtdbQuery, limitToLast, orderByChild, get as rtdbGet, child, off,
  increment as rtdbIncrement, startAfter as rtdbStartAfter, orderByKey, onChildRemoved, goOnline, goOffline,
} from 'firebase/database';
