/** The short names the value window shows, by the value's id. A value not listed keeps its own name. */
export const VALUE_NAMES: Readonly<Record<string, string>> = {
  "ready:device_type": "Device type",
  "ready:visitor_region": "Region code",
  "ready:visitor_region_name": "Region",
  "ready:referrer": "Came from",
  "ready:screen_id": "Screen ID",
  "ready:seconds_on_screen": "Screen seconds",
  "ready:seconds_in_quote": "Funnel seconds",
  "ready:answer_label": "Answer label",
  "ready:rank_position": "List position",
  "ready:rank_count": "List items",
  "ready:plan_days": "Plan length",
  "ready:offer_arm": "Offer method",
  "ready:checkout_coupon_id": "Provider coupon ID",
  "ready:first_purchase": "Purchase kind",
  "ready:back_from_payment": "Left payment",
  "ready:addon_bought": "Add-on bought",
  "ready:final_predicted_value": "Final predicted value",
  "ready:ga4_measurement_id": "Measurement ID",
  "ready:ad_ids": "All ad details",
  "ready:visitor_id": "Visitor ID",
  "ready:link_discount_code": "Link discount code",
  "ready:link_referral_code": "Link referral code",
  "ready:screen_report_name": "Report screen name",
  "ready:ab_report_name": "Report version name",
  "ready:click_fbclid": "Facebook click ID",
  "ready:click_gclid": "Google click ID",
  "ready:click_ttclid": "TikTok click ID",
  "ready:fbp": "Facebook browser ID",
  "ready:click_aleid": "AppLovin click ID",
  "ready:click_alart": "AppLovin alternate ID",
};

// Shared by the short picker and the inline plan before the picker opens.
export const VALUE_NAME_SCRIPT = `    var shortNames = ${JSON.stringify(VALUE_NAMES)};
    function nameOf(item) {
      if (item.id.indexOf('ready:unitlabel_') === 0) return item.label.replace(/ · unit chosen$/, ' unit');
      if (item.id.indexOf('ready:price_in_') === 0) return item.label.replace(/^Price in (.*) for the chosen plan$/, 'Price: $1');
      if (item.id.indexOf('ready:click_') === 0 && !shortNames[item.id]) return item.label.replace(/^Click id: /, 'Click ID: ');
      if (item.id.indexOf('ready:m_') !== 0) return shortNames[item.id] || item.label;
      var key = item.id.slice('ready:m_'.length);
      if (key === 'total_time_ms') return 'Event total time';
      if (key === 'url') return 'Event link';
      if (key === 'ab_variant') return 'Event A/B variant';
      if (key === 'ecommerce') return 'Event purchase items';
      return 'Event ' + key.split('_').map(function (word) {
        if (word === 'id') return 'ID';
        if (word === 'ids') return 'IDs';
        return word === 'addon' ? 'add-on' : word;
      }).join(' ');
    }
`;
