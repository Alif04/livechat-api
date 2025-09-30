const mongoose = require("mongoose");

const responseTimeSchema = new mongoose.Schema({
  chatId: String,
  user: String,
  userName: String,
  message: String,
  receivedAt: Date,
  respondedAt: Date,
  responseTime: Number, // dalam milidetik
});

module.exports = mongoose.model("ResponseTime", responseTimeSchema, "response_time_db");
