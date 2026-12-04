import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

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
const db = client.db("hatbarao");
const eventsCollection = db.collection("events");
const joinedCollection = db.collection("joinedEvents");

client
  .db("admin")
  .command({ ping: 1 })
  .then(() => console.log("MongoDB connected"))
  .catch((error) => console.error("MongoDB error:", error.message));

app.get("/", (req, res) => {
  res.send("HatBarao server is running");
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});

export default app;