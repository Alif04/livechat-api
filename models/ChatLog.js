const mongoose = require("mongoose");

const chatLogSchema = new mongoose.Schema({
  chatId: String,
  sender: String,
  userName: String, 
  message: String,
  timestamp: Date,
  fromMe: Boolean, // True jika dari kita, False jika dari user
  isRead: { type: Boolean, default: false },
});

module.exports = mongoose.model("ChatLog", chatLogSchema, "chat_logs_db");
