import PDFDocument from 'pdfkit';

/**
 * Generate a formatted PDF Buffer for a RETINA RICE invoice.
 */
export function buildInvoicePdfBuffer({ invoice, publicInfo }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const business = publicInfo?.business || {};
    const owners = publicInfo?.owners || [];

    // Header Band
    doc.rect(40, 35, 515, 64).fill('#1B4332');
    doc
      .fillColor('#E9C46A')
      .fontSize(20)
      .font('Helvetica-Bold')
      .text(business.business_name || 'RETINA RICE', 55, 48);
    doc
      .fillColor('#FFFFFF')
      .fontSize(10)
      .font('Helvetica')
      .text(business.tagline_en || 'Wholesale Rice, Wheat, Pulses & Flour Supply', 55, 74);

    doc
      .fillColor('#E9C46A')
      .fontSize(11)
      .font('Helvetica-Bold')
      .text(String(invoice.invoice_type || 'sale').toUpperCase().replace('_', ' '), 380, 50, {
        width: 160,
        align: 'right'
      });
    doc
      .fillColor('#FFFFFF')
      .fontSize(11)
      .text(invoice.invoice_number, 380, 68, { width: 160, align: 'right' });

    // Business & Party Metadata
    let y = 115;
    doc.fillColor('#16241C').fontSize(9.5).font('Helvetica-Bold').text('From:', 40, y);
    doc.font('Helvetica').text(
      [
        business.business_name || 'RETINA RICE',
        `Address: ${business.address_en || 'To be updated'}`,
        `GSTIN: ${business.gst_number || 'Pending update / CA confirmation'}`,
        `Phone: ${business.contact_phone || 'To be updated'}`
      ].join('\n'),
      40,
      y + 14,
      { width: 250 }
    );

    doc.font('Helvetica-Bold').text('Party / Buyer:', 310, y);
    doc.font('Helvetica').text(
      [
        invoice.party_name,
        invoice.party_city ? `City: ${invoice.party_city}` : '',
        invoice.party_phone ? `Phone: ${invoice.party_phone}` : '',
        invoice.party_gstin ? `GSTIN: ${invoice.party_gstin}` : '',
        `Date: ${new Date(invoice.created_at || Date.now()).toLocaleDateString('en-IN')}`
      ]
        .filter(Boolean)
        .join('\n'),
      310,
      y + 14,
      { width: 245 }
    );

    // Items Table Header
    y = 205;
    doc.rect(40, y, 515, 22).fill('#E9F5EE');
    doc.fillColor('#1B4332').font('Helvetica-Bold').fontSize(8.5);
    doc.text('Item / Lot / Mill', 46, y + 6, { width: 175 });
    doc.text('Pack', 225, y + 6, { width: 42, align: 'right' });
    doc.text('Bags', 270, y + 6, { width: 42, align: 'right' });
    doc.text('Kg', 315, y + 6, { width: 50, align: 'right' });
    doc.text('Rate', 368, y + 6, { width: 48, align: 'right' });
    doc.text('HSN / GST', 420, y + 6, { width: 65, align: 'right' });
    doc.text('Total', 488, y + 6, { width: 62, align: 'right' });

    y += 28;
    let totalBags = 0;
    let totalKg = 0;

    for (const item of invoice.items || []) {
      const bags = Number(item.bags);
      const kg = Number(item.total_kg);
      totalBags += bags;
      totalKg += kg;

      doc.fillColor('#16241C').font('Helvetica-Bold').fontSize(8.5);
      doc.text(item.description, 46, y, { width: 175 });
      doc.font('Helvetica').fontSize(7.8).fillColor('#4B5E53');
      doc.text(`Lot: ${item.lot_number} • Mill: ${item.rice_mill}`, 46, y + 12, { width: 175 });

      doc.fillColor('#16241C').fontSize(8.5);
      doc.text(`${item.bag_size_kg}kg`, 225, y + 3, { width: 42, align: 'right' });
      doc.text(bags.toFixed(2), 270, y + 3, { width: 42, align: 'right' });
      doc.text(kg.toFixed(1), 315, y + 3, { width: 50, align: 'right' });
      doc.text(Number(item.rate_per_bag).toFixed(2), 368, y + 3, { width: 48, align: 'right' });
      doc.text(`${item.hsn_code} (${Number(item.gst_rate_percent)}%)`, 420, y + 3, {
        width: 65,
        align: 'right'
      });
      doc.font('Helvetica-Bold').text(Number(item.line_total).toFixed(2), 488, y + 3, {
        width: 62,
        align: 'right'
      });

      y += 30;
      doc.moveTo(40, y - 4).lineTo(555, y - 4).strokeColor('#DCE4DE').lineWidth(0.5).stroke();

      if (y > 690) {
        doc.addPage();
        y = 50;
      }
    }

    // Weight & Financial Summary
    y += 12;
    doc.font('Helvetica').fontSize(9).fillColor('#4B5E53');
    doc.text(
      `Total Weight: ${totalBags.toFixed(2)} Bags | ${totalKg.toFixed(2)} Kg | ${(totalKg / 100).toFixed(2)} Quintals | ${(totalKg / 1000).toFixed(3)} Tons`,
      40,
      y,
      { width: 320 }
    );

    doc.fillColor('#16241C').font('Helvetica').fontSize(10);
    doc.text(`Subtotal: INR ${Number(invoice.subtotal).toFixed(2)}`, 370, y, {
      width: 185,
      align: 'right'
    });
    doc.text(`GST Total: INR ${Number(invoice.gst_total).toFixed(2)}`, 370, y + 16, {
      width: 185,
      align: 'right'
    });
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#1B4332');
    doc.text(`Grand Total: INR ${Number(invoice.grand_total).toFixed(2)}`, 370, y + 36, {
      width: 185,
      align: 'right'
    });

    // Footer Note & Partners
    const footerY = 740;
    doc.font('Helvetica').fontSize(8).fillColor('#4B5E53');
    doc.text(
      business.gst_note_en || 'GST rate and HSN code depend on packing and are confirmed by CA.',
      40,
      footerY,
      { width: 515 }
    );
    const ownerNames = owners.map((o) => o.full_name).join(' • ');
    if (ownerNames) {
      doc.text(`Partners: ${ownerNames}`, 40, footerY + 14, { width: 515 });
    }

    doc.end();
  });
}

export function buildInvoiceWhatsappShare({ invoice, business }) {
  const lines = [
    `*${business?.business_name || 'RETINA RICE'}*`,
    `Invoice: *${invoice.invoice_number}* (${String(invoice.invoice_type).replace('_', ' ').toUpperCase()})`,
    `Party: ${invoice.party_name}`,
    '',
    ...(invoice.items || []).map(
      (it) =>
        `• ${it.description} | Lot ${it.lot_number} | ${Number(it.bags)} x ${it.bag_size_kg}kg = ${Number(it.total_kg)}kg | INR ${Number(it.line_total).toFixed(2)}`
    ),
    '',
    `Subtotal: INR ${Number(invoice.subtotal).toFixed(2)}`,
    `GST: INR ${Number(invoice.gst_total).toFixed(2)}`,
    `*Grand Total: INR ${Number(invoice.grand_total).toFixed(2)}*`
  ];

  const text = lines.join('\n');
  const rawPhone = String(invoice.party_phone || business?.whatsapp_number || '').replace(/[^\d]/g, '');
  const url =
    rawPhone.length >= 10
      ? `https://wa.me/${rawPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

  return { text, url };
}
