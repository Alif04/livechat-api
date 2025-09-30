const mongoose = require("mongoose");

const ClosedChatSchema = new mongoose.Schema({
  chatId: { type: String, required: true },
  admin: { type: String, required: true },
  userName: { type: String, required: true },
  closedAt: { type: Date, required: true },
  avgResponseTime: Number
});

module.exports = mongoose.model("ClosedChat", ClosedChatSchema);
