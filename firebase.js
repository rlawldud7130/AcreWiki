// firebase.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

export  const firebaseConfig = {
    apiKey: "AIzaSyC84xhdo1QNiLsuZ0SHpjWkLwFwZ1or6q8",
    authDomain: "acre-d5bae.firebaseapp.com",
    projectId: "acre-d5bae",
    storageBucket: "acre-d5bae.firebasestorage.app",
    messagingSenderId: "243128264153",
    appId: "1:243128264153:web:bf5d03e2c2312e5b8e25c8",
    measurementId: "G-059T7H911Z"
  };

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
