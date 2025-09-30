const express = require('express');
const Template = require('../models/Template');

const router = express.Router();

// 🟢 Get All Templates
router.get('/', async (req, res) => {
  try {
    const { subCategory } = req.query; // Ambil query parameter subCategory

    let filter = {}; // Inisialisasi filter kosong

    if (subCategory) {
      filter.subCategory = { $regex: subCategory, $options: 'i' }; // Pencarian case-insensitive
    }

    const templates = await Template.find(filter);
    res.json(templates);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// 🟢 Get Template by ID
router.get('/:id', async (req, res) => {
  try {
    const template = await Template.findById(req.params.id);
    if (!template) return res.status(404).json({ error: 'Template Not Found' });
    res.json(template);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// 🟢 Create New Template
router.post('/', async (req, res) => {
  try {
    const newTemplate = new Template(req.body);
    await newTemplate.save();
    res.status(201).json(newTemplate);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// 🟢 Update Template by ID
router.put('/:id', async (req, res) => {
  try {
    const updatedTemplate = await Template.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updatedTemplate) return res.status(404).json({ error: 'Template Not Found' });
    res.json(updatedTemplate);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// 🟢 Delete Template by ID
router.delete('/:id', async (req, res) => {
  try {
    const deletedTemplate = await Template.findByIdAndDelete(req.params.id);
    if (!deletedTemplate) return res.status(404).json({ error: 'Template Not Found' });
    res.json({ message: 'Template Deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.patch('/:id/status', async (req, res) => {
    try {
      const template = await Template.findById(req.params.id);
      if (!template) return res.status(404).json({ error: 'Template Not Found' });
  
      // Toggle status
      template.status = template.status === 'Active' ? 'Inactive' : 'Active';
      await template.save();
  
      res.json({ message: 'Status Updated', template });
    } catch (error) {
      res.status(500).json({ error: 'Internal Server Error' });
    }
  });

module.exports = router;
