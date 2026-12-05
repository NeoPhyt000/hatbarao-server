import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { attachDatabasePool } from "@vercel/functions";

const app = express();
const port = process.env.PORT || 5000;

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
app.use(express.json());

const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";
const JWKS = createRemoteJWKSet(new URL(`${clientUrl}/api/auth/jwks`));

const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "Unauthorized" });

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: clientUrl,
      audience: clientUrl,
    });
    req.user = payload;
    next();
  } catch (error) {
    console.error("JWT error:", error.message);
    res.status(401).json({ message: "Invalid or expired token" });
  }
};

const client = new MongoClient(process.env.MONGODB_URI);
attachDatabasePool(client);
const db = client.db("hatbarao");
const eventsCollection = db.collection("events");
const joinedCollection = db.collection("joinedEvents");

let dbReady;
const connectDB = () => {
  dbReady ??= client
    .connect()
    .then(() => joinedCollection.createIndex({ eventId: 1, userEmail: 1 }, { unique: true }))
    .catch((error) => {
      dbReady = undefined;
      throw error;
    });
  return dbReady;
};

app.use(async (req, res, next) => {
  if (req.path === "/") return next();
  await connectDB();
  next();
});


const eventTypes = ["Cleanup", "Plantation", "Donation", "Medical Camp", "Education", "Blood Donation"];

const getToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

const validateEvent = (body) => {
  const fields = ["title", "description", "eventType", "thumbnail", "location", "eventDate"];
  const event = {};
  for (const field of fields) {
    if (typeof body[field] !== "string" || !body[field].trim()) {
      return { error: `${field} is required` };
    }
    event[field] = body[field].trim();
  }
  if (!eventTypes.includes(event.eventType)) return { error: "Invalid event type" };
  if (!/^https?:\/\//.test(event.thumbnail)) return { error: "Invalid image URL" };

  const date = new Date(`${event.eventDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(`${event.eventDate}T`)) {
    return { error: "Invalid date" };
  }
  if (event.eventDate <= getToday()) return { error: "Event date must be in the future" };
  return { event };
};

app.post("/events", verifyToken, async (req, res) => {
  const { error, event } = validateEvent(req.body || {});
  if (error) return res.status(400).json({ message: error });

  const result = await eventsCollection.insertOne({
    ...event,
    creatorEmail: req.user.email,
    creatorName: req.user.name,
    createdAt: new Date(),
  });
  res.status(201).json(result);
});


app.get("/recent-events", async (req, res) => {
  const events = await eventsCollection
    .find({ eventDate: { $gte: getToday() } }, { projection: { creatorEmail: 0 } })
    .sort({ eventDate: 1 })
    .limit(6)
    .toArray();
  res.json(events);
});


app.get("/events", async (req, res) => {
  const { search, type } = req.query;
  const query = { eventDate: { $gte: getToday() } };

  if (typeof search === "string" && search.trim()) {
    const safe = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.title = { $regex: safe, $options: "i" };
  }
  if (typeof type === "string" && eventTypes.includes(type)) {
    query.eventType = type;
  }

  const events = await eventsCollection
    .find(query, { projection: { creatorEmail: 0 } })
    .sort({ eventDate: 1 })
    .toArray();
  res.json(events);
});

app.get("/events/:id", async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) return res.status(404).json({ message: "Event not found" });

    const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
  if (!event) return res.status(404).json({ message: "Event not found" });
  res.json(event);
});


app.post("/joined-events/:eventId", verifyToken, async (req, res) => {
  const { eventId } = req.params;
  if (!ObjectId.isValid(eventId)) return res.status(404).json({ message: "Event not found" });

  const event = await eventsCollection.findOne({ _id: new ObjectId(eventId) });
  if (!event) return res.status(404).json({ message: "Event not found" });
  if (event.eventDate < getToday()) {
    return res.status(400).json({ message: "This event has already passed" });
  }

  try {
    await joinedCollection.insertOne({
      eventId: event._id,
      eventTitle: event.title,
      userEmail: req.user.email,
      userName: req.user.name,
      joinedAt: new Date(),
    });
    res.status(201).json({ joined: true });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "You already joined this event" });
    }
    throw error;
  }
});


app.get("/joined-events/:eventId", verifyToken, async (req, res) => {
  const { eventId } = req.params;
  if (!ObjectId.isValid(eventId)) return res.json({ joined: false });

  const record = await joinedCollection.findOne({
    eventId: new ObjectId(eventId),
    userEmail: req.user.email,
  });
  res.json({ joined: Boolean(record) });
});

app.get("/joined-events", verifyToken, async (req, res) => {
  const events = await joinedCollection
    .aggregate([
      { $match: { userEmail: req.user.email } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
      { $replaceRoot: { newRoot: "$event" } },
      { $sort: { eventDate: 1 } },
      { $project: { creatorEmail: 0 } },
    ])
    .toArray();
  res.json(events);
});


app.get("/my-events", verifyToken, async (req, res) => {
  const events = await eventsCollection
    .find({ creatorEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.json(events);
});


app.patch("/events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) return res.status(404).json({ message: "Event not found" });

  const { error, event } = validateEvent(req.body || {});
  if (error) return res.status(400).json({ message: error });

  const result = await eventsCollection.updateOne(
    { _id: new ObjectId(id), creatorEmail: req.user.email },
    { $set: event }
  );
  if (!result.matchedCount) return res.status(403).json({ message: "You cannot update this event" });
  res.json({ updated: true });
});

app.delete("/events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) return res.status(404).json({ message: "Event not found" });

  const eventId = new ObjectId(id);
  const result = await eventsCollection.deleteOne({ _id: eventId, creatorEmail: req.user.email });
  if (!result.deletedCount) return res.status(403).json({ message: "You cannot delete this event" });

  await joinedCollection.deleteMany({ eventId });
  res.json({ deleted: true });
});




app.get("/", (req, res) => {
  res.send("HatBarao server is running");
});


app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status || 500).json({ message: "Something went wrong" });
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});

export default app;