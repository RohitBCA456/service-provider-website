import { Booking } from "../Models/Booking.Model.js";
import { User } from "../Models/User.Model.js";
import { Message } from "../Models/Message.Model.js";
import { isValidObjectId } from "mongoose";
import moment from "moment";
import axios from "axios";

export const bookProvider = async (req, res) => {
  const { providerId, services } = req.body;

  if (req.user.role !== "customer") {
    return res.status(403).json({ message: "Only customers can book" });
  }
  if (!isValidObjectId(providerId) || !Array.isArray(services) || !services.length) {
    return res.status(400).json({ message: "Missing credentials" });
  }

  const provider = await User.findOne({ _id: providerId, role: "provider" });
  if (!provider) {
    return res.status(404).json({ message: "Provider not found" });
  }

  const offered = provider.servicesOffered.map((s) => s.trim().toLowerCase());
  if (!services.every((s) => offered.includes(String(s).trim().toLowerCase()))) {
    return res.status(400).json({ message: "Service not offered" });
  }

  const newBooking = await Booking.create({
    serviceName: services,
    customerId: req.user.id,
    providerId,
  });

  return res
    .status(200)
    .json({ success: true, message: "Booking successfull", newBooking });
};

export const getBookingStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const userId = req.user?.id;
    const role = req.user?.role;

    if (!userId || !role) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const filter = {};

    if (status) {
      filter.status = status.toLowerCase();
    }

    if (role === "customer") {
      filter.customerId = userId;
    } else if (role === "provider") {
      filter.providerId = userId;
    } else {
      return res.status(400).json({ message: "Invalid user role" });
    }

    const bookings = await Booking.find(filter).lean();

    const userIdsToFetch = bookings.map((b) =>
      role === "customer" ? b.providerId : b.customerId,
    );

    const users = await User.find(
      { _id: { $in: userIdsToFetch } },
      "avatar email name",
    ).lean();

    const userMap = {};
    users.forEach((user) => {
      userMap[user._id.toString()] = user;
    });

    const roomQueries = bookings.map((b) => {
      const targetId = role === "customer" ? b.providerId : b.customerId;
      const sortedIds = [userId, targetId.toString()].sort();
      return {
        roomId: sortedIds.join("-"),
        receiverId: userId,
      };
    });

    const unreadCounts = await Promise.all(
      roomQueries.map(({ roomId, receiverId }) =>
        Message.countDocuments({
          roomId,
          receiverId,
          isRead: false,
        }),
      ),
    );

    const formatted = bookings.map((booking, index) => {
      const targetId =
        role === "customer" ? booking.providerId : booking.customerId;

      const userData = userMap[targetId.toString()] || {};

      return {
        bookingId: booking._id,
        status: booking.status,
        services: booking.serviceName,
        timeSlot: booking.timeSlot || null,
        rating: booking.rating || null,
        paid: booking.paid || false,
        payment: booking.payment || null,
        unreadCount: unreadCounts[index],
        user: {
          id: targetId,
          avatar: userData.avatar || null,
          email: userData.email || null,
          name: userData.name || "Unknown",
        },
        canDelete: role === "customer" && booking.status === "pending",
      };
    });

    res.status(200).json({ bookings: formatted });
  } catch (error) {
    console.error("Error fetching booking status:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const getBookingStats = async (req, res) => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;

    let filter = {};
    if (role === "customer") {
      filter.customerId = userId;
    } else if (role === "provider") {
      filter.providerId = userId;
    } else {
      return res.status(400).json({ message: "Invalid user role" });
    }

    const allBookings = await Booking.find(filter);

    const stats = {
      total: allBookings.length,
      pending: allBookings.filter((b) => b.status === "pending").length,
      accepted: allBookings.filter((b) => b.status === "accepted").length,
      rejected: allBookings.filter((b) => b.status === "rejected").length,
      unreadRoomsCount: 0,
    };

    const unreadMessages = await Message.find({
      receiverId: userId,
      isRead: false,
    }).select("senderId roomId");

    const roomSet = new Set();

    for (let msg of unreadMessages) {
      const booking = await Booking.findOne({
        $or: [
          { customerId: userId, providerId: msg.senderId },
          { providerId: userId, customerId: msg.senderId },
        ],
        status: { $ne: "rejected" }, 
      });

      if (booking) {
        roomSet.add(msg.roomId);
      }
    }

    stats.unreadRoomsCount = roomSet.size;

    res.status(200).json(stats);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Allowed moves: current status -> next status
const TRANSITIONS = {
  pending: ["accepted", "rejected"],
  accepted: ["completed", "rejected"],
};

export const updateStatus = async (req, res) => {
  try {
    const { status, timeSlot } = req.body;

    const booking = isValidObjectId(req.params.id)
      ? await Booking.findOne({ _id: req.params.id, providerId: req.user.id })
      : null;
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    if (!TRANSITIONS[booking.status]?.includes(status)) {
      return res.status(400).json({ message: "Invalid status change" });
    }
    if (status === "accepted" && !(timeSlot?.date && timeSlot?.time)) {
      return res.status(400).json({ message: "A date and time are required" });
    }

    booking.status = status;
    if (status === "accepted") booking.timeSlot = timeSlot;
    await booking.save();

    await User.findByIdAndUpdate(req.user.id, {
      availability: status !== "accepted",
    });

    res.status(200).json(booking);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server Error" });
  }
};

// Returns the booking only if this customer may pay for it now.
const findPayableBooking = async (bookingId, customerId) => {
  if (!isValidObjectId(bookingId)) return null;
  return Booking.findOne({ _id: bookingId, customerId, status: "completed" });
};

const getPaypalAccessToken = async () => {
  const auth = Buffer.from(
    `${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`,
  ).toString("base64");
  const response = await axios({
    url: "https://api-m.sandbox.paypal.com/v1/oauth2/token",
    method: "post",
    data: "grant_type=client_credentials",
    headers: { Authorization: `Basic ${auth}` },
  });
  return response.data.access_token;
};

export const createPaypalOrder = async (req, res) => {
  try {
    const { bookingId } = req.body;

    const booking = await findPayableBooking(bookingId, req.user.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.paid) return res.status(400).json({ message: "Already paid" });

    const provider = await User.findById(booking.providerId);
    if (!provider)
      return res.status(404).json({ message: "Provider not found" });

    let totalAmount = 0;
    const inrToUsd = parseFloat(process.env.INR_TO_USD_RATE) || 0.012;

    if (provider.servicesOffered && provider.Pricing) {
      booking.serviceName.forEach((bookedService) => {
        const serviceIndex = provider.servicesOffered.findIndex(
          (s) =>
            s?.trim().toLowerCase() === bookedService?.trim().toLowerCase(),
        );
        if (serviceIndex !== -1 && provider.Pricing[serviceIndex] != null) {
          const priceInUsd = parseFloat(
            (provider.Pricing[serviceIndex] * inrToUsd).toFixed(2),
          );
          totalAmount += priceInUsd;
        } else {
          console.warn(`Price not found for service: "${bookedService}"`);
        }
      });
    }

    console.log("Calculated Total Amount:", totalAmount);

    if (totalAmount <= 0) {
      return res.status(400).json({
        error: "Total amount must be greater than zero.",
      });
    }

    const accessToken = await getPaypalAccessToken();

    const response = await axios({
      url: "https://api-m.sandbox.paypal.com/v2/checkout/orders",
      method: "post",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      data: {
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: bookingId.toString(),
            amount: {
              currency_code: "USD",
              value: totalAmount.toFixed(2),
            },
            description: `Services: ${booking.serviceName.join(", ")}`,
          },
        ],
      },
    });

    res.status(200).json({ id: response.data.id });
  } catch (error) {
    console.error("PayPal Error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to create PayPal order" });
  }
};

export const capturePaypalOrder = async (req, res) => {
  try {
    const { orderID, bookingId } = req.body;
    if (!/^[A-Za-z0-9-]+$/.test(orderID || "")) {
      return res.status(400).json({ error: "Invalid order" });
    }

    const booking = await findPayableBooking(bookingId, req.user.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.paid) {
      return res
        .status(200)
        .json({ success: true, message: "Already processed" });
    }

    const accessToken = await getPaypalAccessToken();
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
    const orderUrl = `https://api-m.sandbox.paypal.com/v2/checkout/orders/${orderID}`;

    // The order must be the one created for this booking, or a cheap order
    // could be used to mark an expensive booking as paid.
    const order = await axios({ url: orderUrl, method: "get", headers });
    if (order.data.purchase_units?.[0]?.reference_id !== bookingId) {
      return res.status(400).json({ error: "Order does not match booking" });
    }

    const { data } = await axios({
      url: `${orderUrl}/capture`,
      method: "post",
      headers,
    });
    const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
    if (data.status !== "COMPLETED" || capture?.status !== "COMPLETED") {
      return res.status(400).json({ error: "Payment not captured" });
    }

    // Record the customer's payment before the payout, so a payout failure
    // can never make them look unpaid.
    const amount = parseFloat(capture.amount.value);
    booking.paid = true;
    booking.payment = {
      method: "paypal",
      transactionId: capture.id,
      amount,
      paidAt: new Date(),
    };
    await booking.save();

    try {
      const provider = await User.findById(booking.providerId);
      await axios({
        url: "https://api-m.sandbox.paypal.com/v1/payments/payouts",
        method: "post",
        headers,
        data: {
          sender_batch_header: {
            sender_batch_id: `payout_${bookingId}`,
            email_subject: "You have a payout!",
            recipient_type: "EMAIL",
          },
          items: [
            {
              recipient_wallet: "PAYPAL",
              amount: { value: (amount * 0.9).toFixed(2), currency: "USD" },
              note: `Payment for booking ${bookingId}`,
              receiver: provider.paypalEmail,
            },
          ],
        },
      });
      booking.payoutStatus = "initiated";
    } catch (error) {
      console.error("Payout Error:", error.response?.data || error.message);
      booking.payoutStatus = "failed";
    }
    await booking.save();

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Capture Error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to complete transaction" });
  }
};

export const getPaypalClientId = async (req, res) => {
  try {
    const clientId = process.env.PAYPAL_CLIENT_ID || null;
    return res.status(200).json({ clientId });
  } catch (err) {
    console.error("Error fetching PayPal client id:", err);
    return res.status(500).json({ message: "Server Error" });
  }
};

export const submitRating = async (req, res) => {
  try {
    const { bookingId, rating } = req.body;

    const stars = Number(rating);
    if (!isValidObjectId(bookingId) || !Number.isInteger(stars) || stars < 1 || stars > 5)
      return res
        .status(400)
        .json({ message: "Booking ID and rating required" });

    const booking = await Booking.findOne({
      _id: bookingId,
      customerId: req.user.id,
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    if (booking.status !== "completed")
      return res
        .status(400)
        .json({ message: "Can only rate completed appointments" });

    if (!booking.paid)
      return res
        .status(400)
        .json({ message: "Payment required before rating" });

    if (booking.rating) {
      return res.status(400).json({ message: "Booking already rated" });
    }

    booking.rating = parseFloat(rating);
    await booking.save();

    const provider = await User.findById(booking.providerId);
    if (!provider)
      return res.status(404).json({ message: "Provider not found" });

    const currentRating = provider.rating || 0;
    const currentReviewCount = provider.review || 0;

    const newReviewCount = currentReviewCount + 1;
    const newRating =
      (currentRating * currentReviewCount + parseFloat(rating)) /
      newReviewCount;

    provider.rating = parseFloat(newRating.toFixed(1));
    provider.review = newReviewCount;
    await provider.save();

    return res.status(200).json({
      message: "Rating submitted successfully",
      bookingRating: booking.rating,
      providerNewAverage: newRating.toFixed(1),
      totalReviews: newReviewCount,
    });
  } catch (err) {
    console.error("Rating Error:", err);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

export const getBookingChartData = async (req, res) => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;

    if (!userId || !role) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const filter = {};
    if (role === "provider") {
      filter.providerId = userId;
    } else if (role === "customer") {
      filter.customerId = userId;
    } else {
      return res.status(400).json({ message: "Invalid user role" });
    }

    const dates = [];
    for (let i = 6; i >= 0; i--) {
      dates.push(moment().subtract(i, "days").startOf("day"));
    }

    const dailyCounts = dates.map((date) => ({
      date: date.format("YYYY-MM-DD"),
      bookings: 0,
    }));

    const startDate = moment().subtract(6, "days").startOf("day").toDate();
    const endDate = moment().endOf("day").toDate();

    const bookings = await Booking.find({
      ...filter,
      createdAt: { $gte: startDate, $lte: endDate },
    }).lean();

    for (const booking of bookings) {
      const day = moment(booking.createdAt).format("YYYY-MM-DD");
      const found = dailyCounts.find((d) => d.date === day);
      if (found) found.bookings++;
    }

    return res.status(200).json({ weeklyData: dailyCounts });
  } catch (err) {
    console.error("Chart Data Error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};
