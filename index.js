import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient } from "mongodb";

const app = express();
const port = process.env.PORT || 5000;

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
app.use(express.json());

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