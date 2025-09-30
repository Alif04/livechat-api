const mongoose = require("mongoose");

const broadcastStatusSchema = new mongoose.Schema({
  number: String,
  message: String,
  status: String, // "Sent", "Failed"
  timestamp: Date,
});

module.exports = mongoose.model("BroadcastStatus", broadcastStatusSchema, "broadcast_status_db");
