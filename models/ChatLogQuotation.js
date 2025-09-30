const mongoose = require("mongoose");

const chatLogQuotationSchema = new mongoose.Schema({
  chatId: String,
  sender: String,
  userName: String,
  message: String,
  timestamp: Date,
});

module.exports = mongoose.model("ChatLogQuotation", chatLogQuotationSchema, "chat_logs_quotation_db");
