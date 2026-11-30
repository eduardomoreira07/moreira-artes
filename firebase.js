// firebase.js — Configuração Firebase SDK v10+ Modular via CDN
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCXa8jUGdYgzxsiSQ8p2xo3WTnsiKBl4sI",
  authDomain: "moreiraartes-tcc.firebaseapp.com",
  projectId: "moreiraartes-tcc",
  storageBucket: "moreiraartes-tcc.firebasestorage.app",
  messagingSenderId: "1987935455",
  appId: "1:1987935455:web:4cb41cbf04d7154d78fd6a"
};

// ⬇️ ALTERE AQUI PARA O SEU NÚMERO DE WHATSAPP (55 + DDD + Número, tudo junto)
export const WHATSAPP_LOJA = "5545999865756";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);