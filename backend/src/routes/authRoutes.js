import express from 'express';
import axios from 'axios';
import { adminAuth as auth, db, admin } from '../config/firebase.js';
import {
  createUser,
  getMe,
  getAllUsers,
  updateUserRole,
  deleteUser,
  suspendUser,
  unsuspendUser,
  forgotPassword,
  logout,
} from '../controllers/authController.js'; // Ensure .js extension for ESM
import { verifyToken } from '../middleware/authMiddleware.js'; // Renamed from protect
import { requireRole } from '../middleware/roleMiddleware.js'; // Import requireRole

const router = express.Router();

/**
 * Login route
 * Verifies user credentials using Firebase Auth REST API.
 * Securely handles authentication without bypassing password checks.
 */
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  try {
    console.log(`[AUTH] Login attempt for: ${email}`);
    
    // Check if using emulator
    const isEmulator = process.env.USE_EMULATOR === 'true';
    const apiKey = process.env.FIREBASE_API_KEY;
    
    if (!apiKey && !isEmulator) {
      console.error('[AUTH] FIREBASE_API_KEY is missing');
      return res.status(500).json({ message: 'Authentication service configuration error' });
    }

    const loginUrl = isEmulator
      ? `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`
      : `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`;

    console.log(`[AUTH] Calling Firebase REST API: ${loginUrl.split('?')[0]}`);

    // Verify credentials via Firebase REST API
    const response = await axios.post(loginUrl, {
      email,
      password,
      returnSecureToken: true
    });

    console.log(`[AUTH] Firebase REST API Success for ${email}`);
    const uid = response.data.localId;
    
    // Fetch associated user data from Firestore
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.exists ? userDoc.data() : {};

    res.json({
      data: {
        token: response.data.idToken,
        refreshToken: response.data.refreshToken,
        email: response.data.email,
        uid: uid,
        fullName: userData.fullName || userData.full_name || response.data.displayName || 'User',
        role: userData.role || 'assignee'
      }
    });
  } catch (err) {
    const errorMsg = err.response?.data?.error?.message || err.message;
    console.error(`[AUTH] Login FAILED for ${email}: ${errorMsg}`);
    
    // DANGER: Double check if there was any other fallback here. 
    // I already removed it, but I'm making sure it's really gone.
    
    res.status(401).json({ message: 'Invalid email or password' });
  }
});

/**
 * Refresh route
 * Exchanges a Firebase refresh token for a new ID token (ID tokens expire after 1 hour).
 */
router.post('/refresh', async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return res.status(400).json({ message: 'Refresh token is required' });
  }

  try {
    const isEmulator = process.env.USE_EMULATOR === 'true';
    const apiKey = process.env.FIREBASE_API_KEY;

    if (!apiKey && !isEmulator) {
      console.error('[AUTH] FIREBASE_API_KEY is missing');
      return res.status(500).json({ message: 'Authentication service configuration error' });
    }

    const refreshUrl = isEmulator
      ? `http://localhost:9099/securetoken.googleapis.com/v1/token?key=fake-api-key`
      : `https://securetoken.googleapis.com/v1/token?key=${apiKey}`;

    const response = await axios.post(
      refreshUrl,
      new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    res.json({
      data: {
        token: response.data.id_token,
        refreshToken: response.data.refresh_token,
      }
    });
  } catch (err) {
    const errorMsg = err.response?.data?.error?.message || err.message;
    console.error(`[AUTH] Token refresh FAILED: ${errorMsg}`);
    res.status(401).json({ message: 'Session expired. Please log in again.' });
  }
});

// Forgot password - sends reset email via Firebase
router.post('/forgot-password', forgotPassword);

// Protected routes
router.get('/me', verifyToken, getMe);
router.post('/logout', verifyToken, logout);

// Super Admin and Editor routes
router.post('/create-user', verifyToken, requireRole(['super_admin']), createUser); 
router.get('/users', verifyToken, requireRole(['super_admin', 'editor', 'assignee']), getAllUsers); 
router.patch('/users/:uid/role', verifyToken, requireRole(['super_admin']), updateUserRole); 
router.patch('/users/:uid/suspend', verifyToken, requireRole(['super_admin']), suspendUser); 
router.patch('/users/:uid/unsuspend', verifyToken, requireRole(['super_admin']), unsuspendUser); 
router.delete('/users/:uid', verifyToken, requireRole(['super_admin']), deleteUser); 

export default router;
