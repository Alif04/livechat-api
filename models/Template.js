const mongoose = require('mongoose');

const TemplateSchema = new mongoose.Schema({
  templateName: { type: String, required: true },
  textHeader: { type: String },
  content: { type: String, required: true },
  category: { type: String, enum: ['Status', 'Reminder', 'Auto Responder', 'Text'], required: true },
  reminderTime: { type: Number, min: 1, max: 12, required: function() { return this.category === 'Reminder'; } },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
  isOperationalHours: { type: Boolean, default: false }, 
  subCategory: { type: String, default: '' }, 
  imageUrl:{type: String, default:''},
  withImage:{ type: Boolean, default: false }, 
}, { timestamps: true });

module.exports = mongoose.model('Template', TemplateSchema);
