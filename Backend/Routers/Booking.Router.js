import { Router } from "express";
import { authMiddleware } from "../Middlewares/Auth.Middleware.js";
import {
  bookProvider,
  getBookingChartData,
  getBookingStats,
  getBookingStatus,
  submitRating,
  createPaypalOrder,
  capturePaypalOrder,
  getPaypalClientId,
  updateStatus,
} from "../Controllers/Booking.Controller.js";

const router = Router();

router.route("/bookProvider").post(authMiddleware, bookProvider);
router.route("/getBookingStatus").post(authMiddleware, getBookingStatus);
router.route("/getBookingStats").get(authMiddleware, getBookingStats);
router.route("/updateStatus/:id").put(authMiddleware, updateStatus);
router.route("/submitRating").post(authMiddleware, submitRating);
router.route("/createPaypalOrder").post(authMiddleware, createPaypalOrder);
router.route("/capturePaypalOrder").post(authMiddleware, capturePaypalOrder);
router.route("/getPaypalClientId").get(getPaypalClientId);
router.route("/getBookingChartData").get(authMiddleware, getBookingChartData);

export default router;
