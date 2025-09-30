const express = require('express')
const router = express.Router()
const OfficeHour = require('../models/OfficeHours')

// Data Default (untuk pertama kali dibuat)
const defaultOfficeHours = [
  { day: 'Sunday', isOpen: false, openTime: '07:00', closeTime: '17:00' },
  { day: 'Monday', isOpen: true, openTime: '07:00', closeTime: '17:00' },
  { day: 'Tuesday', isOpen: true, openTime: '07:00', closeTime: '17:00' },
  { day: 'Wednesday', isOpen: true, openTime: '07:00', closeTime: '17:00' },
  { day: 'Thursday', isOpen: true, openTime: '07:00', closeTime: '17:00' },
  { day: 'Friday', isOpen: true, openTime: '07:00', closeTime: '17:00' },
  { day: 'Saturday', isOpen: true, openTime: '07:00', closeTime: '17:00' }
]

// ✅ GET: Ambil office hours
router.get('/', async (req, res) => {
  try {
    let officeHours = await OfficeHour.find()

    // Jika tidak ada data, buat data default
    if (officeHours.length === 0) {
      officeHours = await OfficeHour.insertMany(defaultOfficeHours)
    }

    res.json(officeHours)
  } catch (error) {
    res.status(500).json({ message: 'Gagal mengambil data', error })
  }
})

// ✅ POST: Simpan atau update office hours
router.post('/', async (req, res) => {
  try {
    const { officeHours } = req.body

    // Loop dan update setiap hari
    for (const item of officeHours) {
      await OfficeHour.findOneAndUpdate(
        { day: item.day },
        item,
        { upsert: true, new: true }
      )
    }

    res.json({ message: 'Office hours saved successfully' })
  } catch (error) {
    res.status(500).json({ message: 'Gagal menyimpan data', error })
  }
})

module.exports = router
