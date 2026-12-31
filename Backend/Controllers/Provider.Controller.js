import { redisClient } from "../config/redis.config.js";
import { Booking } from "../Models/Booking.Model.js";
import { User } from "../Models/User.Model.js";
import { uploadOnCloudinary } from "../utilities/Cloudinary.utilities.js";
import { invalidateProviderCache } from "../utilities/invalidateProviderCache.js";

const PUBLIC_FIELDS =
  "name email avatar role rating review location servicesOffered Pricing availability";

export const getALLNearByProviders = async (req, res) => {
  try {
    const { lat, lng, service } = req.query;
    if (!lat || !lng)
      return res.status(400).json({ message: "Coordinates required" });

    const gridLat = parseFloat(lat).toFixed(2);
    const gridLng = parseFloat(lng).toFixed(2);
    const cacheKey = `geo:v2:providers:${gridLat}:${gridLng}:${service || "all"}`;

    console.log("Fetching providers with cache key:", cacheKey);

    const customerId = req.user?.id;
    if (!customerId) return res.status(401).json({ message: "Unauthorized" });

    const activeBookings = await Booking.find({
      customerId,
      status: { $in: ["pending", "accepted"] },
    }).select("providerId");
    const bookedProviderIds = activeBookings.map((b) =>
      b.providerId?.toString(),
    );

    let providers;
    const cachedData = await redisClient.get(cacheKey);

    if (cachedData) {
      providers = JSON.parse(cachedData);
    } else {
      const query = {
        role: "provider",
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [parseFloat(lng), parseFloat(lat)],
            },
            $maxDistance: 20000,
          },
        },
      };

      if (service) {
        const servicesArray = service
          .split(",")
          .map((s) => s.trim().toLowerCase());
        query.servicesOffered = { $in: servicesArray };
      }

      providers = await User.find(query).select(PUBLIC_FIELDS).lean();

      await redisClient.setex(cacheKey, 600, JSON.stringify(providers));
    }

    const filteredProviders = providers.filter(
      (p) => !bookedProviderIds.includes(p._id.toString()),
    );

    res.json(filteredProviders);
  } catch (error) {
    console.error("Nearby provider error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

export const getSingleProvider = async (req, res) => {
  try {
    const provider = await User.findById(req.params.providerId).select(
      PUBLIC_FIELDS,
    );

    if (!provider || provider.role !== "provider") {
      return res.status(404).json({ error: "Provider not found" });
    }

    return res.json({ provider }); // wrap in an object
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Internal server error while fetching provider" });
  }
};

export const updateProviderProfile = async (req, res) => {
  try {
    const {
      name,
      servicesOffered,
      latitude,
      longitude,
      address,
      pricing,
      paypalEmail,
    } = req.body;
    const avatar = req.file?.path;

    console.log(avatar);

    const provider = await User.findById(req.user?.id);
    if (!provider || provider.role !== "provider") {
      return res.status(404).json({ error: "Provider not found." });
    }

    if (avatar) {
      const uploadResponse = await uploadOnCloudinary(avatar);
      if (!uploadResponse) throw new Error("Avatar upload failed");
      provider.avatar = uploadResponse.secure_url;
    }

    if (paypalEmail) provider.paypalEmail = paypalEmail;

    if (name) provider.name = name;

    // Services and prices are parallel arrays, so they must be added together.
    if (Boolean(servicesOffered) !== Boolean(pricing)) {
      return res.status(400).json({ error: "Service and price go together." });
    }

    if (servicesOffered) {
      provider.servicesOffered = [
        ...(provider.servicesOffered || []),
        servicesOffered.toLowerCase(),
      ];
    }

    if (pricing) {
      provider.Pricing = [...(provider.Pricing || []), pricing];
    }

    if (latitude && longitude && address) {
      provider.location = {
        ...provider.location,
        coordinates: [longitude, latitude],
        address: address,
      };
    }

    await provider.save();

    await redisClient.setex(
      `currentUser:v2:${provider._id}`,
      3600,
      JSON.stringify(provider),
    );

    await invalidateProviderCache();

    return res.json({ message: "Provider updated", provider });
  } catch (error) {
    console.log(error);
    return res
      .status(500)
      .json({ error: "Internal server error while provider profile update." });
  }
};

export const logoutProvider = async (req, res) => {
  try {
    const userId = req.user?.id;

    const provider = await User.findById(userId);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "No user found",
      });
    }

    const options = {
      httpOnly: true,
      secure: true,
      sameSite: "None",
      path: "/",
    };

    return res.status(200).clearCookie("accessToken", options).json({
      success: true,
      message: "Logout Successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal server error while logging out",
    });
  }
};

export const updateServicePair = async (req, res) => {
  try {
    const { index, service, price } = req.body;

    if (index === undefined || !service || !price) {
      return res
        .status(400)
        .json({ message: "Index, service, and price are required." });
    }

    const user = await User.findById(req.user?.id);
    if (!user || user.role !== "provider") {
      return res.status(404).json({ message: "Provider not found." });
    }

    if (!Array.isArray(user.servicesOffered) || !Array.isArray(user.Pricing)) {
      return res
        .status(400)
        .json({ message: "Service or pricing list is invalid." });
    }

    if (!Number.isInteger(index) || index < 0 || index >= user.servicesOffered.length) {
      return res.status(400).json({ message: "Invalid index." });
    }

    user.servicesOffered[index] = service.toLowerCase();
    user.Pricing[index] = price;

    await user.save();

    await invalidateProviderCache();

    await redisClient.setex(
      `currentUser:v2:${user._id}`,
      3600,
      JSON.stringify(user),
    );

    return res.status(200).json({
      message: "Service and pricing updated",
      services: user.servicesOffered,
      pricing: user.Pricing,
    });
  } catch (error) {
    console.error("Error updating service pair:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const deleteServicePair = async (req, res) => {
  try {
    const { index } = req.body;

    if (index === undefined) {
      return res.status(400).json({ message: "Index is required." });
    }

    const user = await User.findById(req.user?.id);
    if (!user || user.role !== "provider") {
      return res.status(404).json({ message: "Provider not found." });
    }

    if (!Number.isInteger(index) || index < 0 || index >= user.servicesOffered.length) {
      return res.status(400).json({ message: "Invalid index." });
    }

    user.servicesOffered.splice(index, 1);
    user.Pricing.splice(index, 1);

    await user.save();

    await invalidateProviderCache();

    await redisClient.setex(
      `currentUser:v2:${user._id}`,
      3600,
      JSON.stringify(user),
    );

    return res.status(200).json({
      message: "Service and pricing deleted",
      services: user.servicesOffered,
      pricing: user.Pricing,
    });
  } catch (error) {
    console.error("Error deleting service pair:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};
