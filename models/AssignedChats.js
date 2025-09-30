const mongoose = require("mongoose");

const AssignedChatSchema = new mongoose.Schema({
  chatId: String,
  user: { type: String, required: true}, // ID user
  userName: { type: String, required: true}, // name user
  admin: { type: String, default: "admin1" }, // Admin yang menangani chat
  assignedAt: { type: Date, default: Date.now }, // Waktu assign
});

module.exports = mongoose.model("AssignedChat", AssignedChatSchema);
