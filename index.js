import "dotenv/config";
import express from "express";
import cors from "cors";

const app = express();
const port = process.env.PORT || 5000;

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
app.use(express.json());

app.get("/", (req, res) => {
  res.send("HatBarao server is running");
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});

export default app;