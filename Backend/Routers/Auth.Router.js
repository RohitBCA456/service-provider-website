import { Router } from "express";
import {
  fetchUserRole,
  getChatHistory,
  getCurrentUser,
  getUserDetails,
  Login,
  markMessagesAsRead,
  getUnreadMessageCount,
  registerUser,
  sendContactMail,
} from "../Controllers/Auth.Controller.js";
import { authMiddleware } from "../Middlewares/Auth.Middleware.js";
import { upload } from "../Middlewares/Multer.Middleware.js";

import { authLimiter, contactLimiter } from "../Middlewares/RateLimit.Middleware.js";

const router = Router();

router.route("/registerUser").post(authLimiter, upload.single("avatar"), registerUser);
router.route("/login").post(authLimiter, Login);
router.route("/fetchUserRole").get(authMiddleware, fetchUserRole);
router.route("/getUserDetails/:userId").get(authMiddleware, getUserDetails);
router.route("/getChatHistory/:roomId").get(authMiddleware, getChatHistory);
router.route("/getCurrentUser").get(authMiddleware, getCurrentUser);
router
  .route("/getUnreadMessageCount")
  .get(authMiddleware, getUnreadMessageCount);
router.route("/markAsRead").post(authMiddleware, markMessagesAsRead);
router.route("/sendEmail").post(contactLimiter, sendContactMail);

export default router;
