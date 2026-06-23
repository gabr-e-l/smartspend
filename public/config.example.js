// Import the functions you need from the CDN SDKs for frontend-only compatibility
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Your web app's Firebase configuration
// Firebase web config is safe to expose publicly (security is enforced via
// Firestore/Auth rules, not by hiding this), but it's still copied via this
// template so config.js can be gitignored as a single source of project secrets.
const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Access Configuration Credential for Groq AI
// Get your key from console.groq.com — DO NOT commit the real key
const GROQ_API_KEY = "YOUR_GROQ_API_KEY";

// Initialize Firebase Services
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Export instances to be used by app.js
export { auth, db, GROQ_API_KEY };