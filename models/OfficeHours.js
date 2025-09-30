const mongoose = require('mongoose')

const officeHourSchema = new mongoose.Schema({
  day: { type: String, required: true, unique: true },
  isOpen: { type: Boolean, default: true },
  openTime: { type: String, default: '07:00' },
  closeTime: { type: String, default: '17:00' }
})

const OfficeHour = mongoose.model('OfficeHour', officeHourSchema)

module.exports = OfficeHour
