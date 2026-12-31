import { test, before, after } from "node:test";
import assert from "node:assert";
import { once } from "node:events";

Object.assign(process.env, {
  MONGO_URI: "mongodb://localhost:27017/sp_test",
  REDIS_HOST: "localhost",
  REDIS_TLS: "false",
  JWT_SECRET: "test-secret",
  RESEND_API_KEY: "re_test",
});

const { default: mongoose } = await import("mongoose");
const { default: request } = await import("supertest");
const { io } = await import("socket.io-client");
const { app, server } = await import("../app.js");
const { redisClient } = await import("../config/redis.config.js");
const { User } = await import("../Models/User.Model.js");
const { Booking } = await import("../Models/Booking.Model.js");

let provider, customer, stranger;

const signUp = async (name, role) => {
  const email = `${name}@test.dev`;
  await request(app)
    .post("/api/v1/auth/registerUser")
    .send({ name, email, password: "pw123456", role, latitude: 27.4, longitude: 94.9, address: "x" })
    .expect(200);
  const res = await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password: "pw123456" })
    .expect(200);
  const cookie = res.headers["set-cookie"][0].split(";")[0];
  const id = (await User.findOne({ email })).id;
  return { id, cookie };
};

before(async () => {
  await mongoose.connection.dropDatabase();
  await User.init();
  await redisClient.flushdb();
  provider = await signUp("pro", "provider");
  customer = await signUp("cust", "customer");
  stranger = await signUp("other", "provider");
  await request(app)
    .put("/api/v1/providers/updateProvider")
    .set("Cookie", provider.cookie)
    .send({ servicesOffered: "Wiring", pricing: 500 })
    .expect(200);
  server.listen(0);
  await once(server, "listening");
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  redisClient.disconnect();
});

test("public profiles expose no secrets", async () => {
  const res = await request(app).get(`/api/v1/providers/getProvider/${provider.id}`).expect(200);
  assert.ok(!("password" in res.body.provider));
  assert.ok(!("accessToken" in res.body.provider));
});

test("cached endpoints work on a cache miss and a hit", async () => {
  for (let i = 0; i < 2; i++) {
    await request(app).get("/api/v1/auth/getCurrentUser").set("Cookie", customer.cookie).expect(200);
    const res = await request(app)
      .get("/api/v1/providers/getAllNearByProviders?lat=27.4&lng=94.9")
      .set("Cookie", customer.cookie)
      .expect(200);
    assert.ok(res.body.length > 0);
    assert.ok(!("password" in res.body[0]));
  }
});

test("only the right people can change and rate a booking", async () => {
  const { body } = await request(app)
    .post("/api/v1/booking/bookProvider")
    .set("Cookie", customer.cookie)
    .send({ providerId: provider.id, services: ["wiring"] })
    .expect(200);
  const url = `/api/v1/booking/updateStatus/${body.newBooking._id}`;
  const slot = { date: "2027-01-05", time: "10:00" };

  await request(app).put(url).set("Cookie", stranger.cookie).send({ status: "rejected" }).expect(404);
  await request(app).put(url).set("Cookie", provider.cookie).send({ status: "completed" }).expect(400);
  await request(app).put(url).set("Cookie", provider.cookie).send({ status: "accepted", timeSlot: slot }).expect(200);
  await request(app).put(url).set("Cookie", provider.cookie).send({ status: "completed" }).expect(200);
  await Booking.updateOne({ _id: body.newBooking._id }, { paid: true });

  const rating = { bookingId: body.newBooking._id, rating: 5 };
  await request(app).post("/api/v1/booking/submitRating").send(rating).expect(401);
  await request(app).post("/api/v1/booking/submitRating").set("Cookie", stranger.cookie).send(rating).expect(404);
  await request(app).post("/api/v1/booking/submitRating").set("Cookie", customer.cookie).send(rating).expect(200);
});

test("chat is delivered, private and unspoofable", async () => {
  const url = `http://localhost:${server.address().port}`;
  const connect = async (user) => {
    const socket = io(url, { extraHeaders: { Cookie: user.cookie }, transports: ["websocket"] });
    await once(socket, "connect");
    return socket;
  };
  const a = await connect(customer);
  const b = await connect(provider);
  const received = new Promise((resolve) => b.once("receive-message", resolve));
  a.emit("send-message", { senderId: stranger.id, receiverId: provider.id, message: "hi" });

  assert.strictEqual((await received).senderId, customer.id);
  a.close();
  b.close();

  const room = [customer.id, provider.id].sort().join("-");
  const path = `/api/v1/auth/getChatHistory/${room}`;
  await request(app).get(path).set("Cookie", stranger.cookie).expect(403);
  const res = await request(app).get(path).set("Cookie", provider.cookie).expect(200);
  assert.strictEqual(res.body.messages.length, 1);
});
