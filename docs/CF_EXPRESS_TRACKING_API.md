# CF-Express Tracking API Documentation

## Overview

This document provides comprehensive information about the CF-Express tracking API for automated delivery status updates. The API has been tested and verified to work correctly.

**Base URL:** `https://www.cf-express.cn/mobile/search_post.php`

**Last Updated:** April 5, 2026

---

## API Endpoint

### Track Package

**Endpoint:** `POST https://www.cf-express.cn/mobile/search_post.php`

**Content-Type:** `multipart/form-data` or `application/x-www-form-urlencoded`

**Method:** POST

---

## Request Parameters

| Parameter | Type   | Required | Description                                           |
|-----------|--------|----------|-------------------------------------------------------|
| `keyword` | string | Yes      | Package type: `1` for domestic, `2` for international |
| `prid`    | string | Yes      | Tracking number (e.g., `SF1569851022657`)            |
| `act`     | string | Yes      | Action type, always use `searchs`                     |
| `lan`     | string | No       | Language code (can be empty string)                   |
| `sub`     | string | No       | Submit button value: `查询` (optional)                |

---

## Request Examples

### cURL Example

```bash
curl -X POST https://www.cf-express.cn/mobile/search_post.php \
  -F "keyword=1" \
  -F "prid=SF1569851022657" \
  -F "act=searchs" \
  -F "lan="
```

### JavaScript/Fetch Example

```javascript
const formData = new FormData();
formData.append('keyword', '1');
formData.append('prid', 'SF1569851022657');
formData.append('act', 'searchs');
formData.append('lan', '');

const response = await fetch('https://www.cf-express.cn/mobile/search_post.php', {
  method: 'POST',
  body: formData
});

const html = await response.text();
```

### Node.js with Axios Example

```javascript
const axios = require('axios');
const FormData = require('form-data');

async function trackPackage(trackingNumber, isInternational = false) {
  const formData = new FormData();
  formData.append('keyword', isInternational ? '2' : '1');
  formData.append('prid', trackingNumber);
  formData.append('act', 'searchs');
  formData.append('lan', '');
  
  const response = await axios.post(
    'https://www.cf-express.cn/mobile/search_post.php',
    formData,
    {
      headers: formData.getHeaders()
    }
  );
  
  return response.data;
}
```

### Postman Setup

1. **Method:** POST
2. **URL:** `https://www.cf-express.cn/mobile/search_post.php`
3. **Body Type:** form-data
4. **Parameters:**
   - `keyword` = `1` (domestic) or `2` (international)
   - `prid` = `SF1569851022657` (your tracking number)
   - `act` = `searchs`
   - `lan` = (leave empty)

---

## Response Format

The API returns an HTML page containing tracking information. The response needs to be parsed to extract tracking data.

### HTML Structure

```html
<div class="smart-result-kuaidinum">SF1569851022657</div>
<table>
  <tr>
    <td class="col1">
      <span class="result-date">2026-03-17</span>
      <span class="result-time">09:28:56</span>
    </td>
    <td class="colstatus">&nbsp;</td>
    <td class="col2">包裹入库Package in storage</td>
  </tr>
  <!-- More tracking events -->
</table>
```

### Parsed Response Example

```json
{
  "trackingNumber": "SF1569851022657",
  "latestStatus": "Delivery successfully(已签收)",
  "events": [
    {
      "date": "2026-03-17",
      "time": "09:28:56",
      "status": "包裹入库Package in storage"
    },
    {
      "date": "2026-03-17",
      "time": "09:28:56",
      "status": "包裹预报Package prediction"
    },
    {
      "date": "2026-03-17",
      "time": "12:48:50",
      "status": "包裹申请打包Package application"
    },
    {
      "date": "2026-03-17",
      "time": "14:46:31",
      "status": "包裹打包Parcel packing"
    },
    {
      "date": "2026-03-17",
      "time": "16:42:42",
      "status": "包裹付款Package payment"
    },
    {
      "date": "2026-03-17",
      "time": "19:06:44",
      "status": "包裹出仓Package out warehouse"
    },
    {
      "date": "2026/03/19",
      "time": "09:12",
      "status": "已收到快件(收货)"
    },
    {
      "date": "2026/03/19",
      "time": "11:52",
      "status": "已发车交航司(干线其他状态)"
    },
    {
      "date": "2026/03/20",
      "time": "23:27",
      "status": "航班已起飞(已出港)"
    },
    {
      "date": "2026/03/21",
      "time": "03:42",
      "status": "航班已落地(已到港)"
    },
    {
      "date": "2026/03/24",
      "time": "10:31",
      "status": "Out for delivery(交货其他状态)"
    },
    {
      "date": "2026/03/24",
      "time": "13:08",
      "status": "Delivery successfully(已签收)"
    }
  ]
}
```

---

## Status Translations

### Chinese to English

| Chinese Status | English Translation | Description |
|----------------|---------------------|-------------|
| 包裹入库 | Package in storage | Package received at warehouse |
| 包裹预报 | Package prediction | Package pre-alert |
| 包裹申请打包 | Package application | Packing requested |
| 包裹打包 | Parcel packing | Package being packed |
| 包裹付款 | Package payment | Payment received |
| 包裹出仓 | Package out warehouse | Dispatched from warehouse |
| 已收到快件 | Received package | Package received by courier |
| 已发车交航司 | Handed to airline | Transferred to airline |
| 航班已起飞 | Flight departed | In transit by air |
| 航班已落地 | Flight arrived | Arrived at destination |
| 已签收 | Signed/Delivered | Successfully delivered |
| Out for delivery | Out for delivery | On the way to recipient |
| Delivery successfully | Delivery successful | Package delivered |

---

## Status Mapping to Inventory System

Map CF-Express statuses to your inventory order statuses:

| CF-Express Status | Inventory Order Status |
|-------------------|------------------------|
| 包裹入库 (Package in storage) | Ready Stock |
| 包裹预报 (Package prediction) | Ready Stock |
| 包裹申请打包 (Package application) | Ready Stock |
| 包裹打包 (Parcel packing) | Ready Stock |
| 包裹付款 (Package payment) | Pending Dispatch |
| 包裹出仓 (Package out warehouse) | Pending Dispatch |
| 已收到快件 (Received package) | Pending Delivery |
| 已发车交航司 (Handed to airline) | Delivery In Progress |
| 航班已起飞 (Flight departed) | Delivery In Progress |
| 航班已落地 (Flight arrived) | Delivery In Progress |
| Out for delivery | Pending Delivery |
| 已签收 (Signed) | Order Completed |
| Delivery successfully | Order Completed |

---

## HTML Parsing Implementation

### Using Cheerio (Node.js)

```javascript
const cheerio = require('cheerio');
const axios = require('axios');
const FormData = require('form-data');

async function getTrackingInfo(trackingNumber, isInternational = false) {
  // Make API request
  const formData = new FormData();
  formData.append('keyword', isInternational ? '2' : '1');
  formData.append('prid', trackingNumber);
  formData.append('act', 'searchs');
  formData.append('lan', '');
  
  const response = await axios.post(
    'https://www.cf-express.cn/mobile/search_post.php',
    formData,
    {
      headers: formData.getHeaders()
    }
  );
  
  // Parse HTML
  const $ = cheerio.load(response.data);
  
  // Extract tracking number
  const trackingNum = $('.smart-result-kuaidinum').text().trim();
  
  // Check if no results
  if ($('.wl_2p').text().includes('查无此单号')) {
    return {
      trackingNumber: trackingNumber,
      found: false,
      message: 'Tracking number not found'
    };
  }
  
  // Extract tracking events
  const events = [];
  $('table tr').each((index, element) => {
    const date = $(element).find('.result-date').text().trim();
    const time = $(element).find('.result-time').text().trim();
    const status = $(element).find('.col2').text().trim();
    
    if (date && time && status) {
      events.push({ date, time, status });
    }
  });
  
  return {
    trackingNumber: trackingNum,
    found: true,
    events: events,
    latestStatus: events.length > 0 ? events[events.length - 1].status : null
  };
}

// Usage
getTrackingInfo('SF1569851022657')
  .then(data => console.log(data))
  .catch(err => console.error(err));
```

### Using Browser (Client-Side)

```javascript
async function getTrackingInfo(trackingNumber, isInternational = false) {
  const formData = new FormData();
  formData.append('keyword', isInternational ? '2' : '1');
  formData.append('prid', trackingNumber);
  formData.append('act', 'searchs');
  formData.append('lan', '');
  
  const response = await fetch('https://www.cf-express.cn/mobile/search_post.php', {
    method: 'POST',
    body: formData
  });
  
  const html = await response.text();
  
  // Parse HTML
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  
  // Extract tracking number
  const trackingNum = doc.querySelector('.smart-result-kuaidinum')?.textContent?.trim();
  
  // Check if no results
  const noResultMsg = doc.querySelector('.wl_2p')?.textContent;
  if (noResultMsg && noResultMsg.includes('查无此单号')) {
    return {
      trackingNumber: trackingNumber,
      found: false,
      message: 'Tracking number not found'
    };
  }
  
  // Extract tracking events
  const events = [];
  const rows = doc.querySelectorAll('table tr');
  
  rows.forEach(row => {
    const date = row.querySelector('.result-date')?.textContent?.trim();
    const time = row.querySelector('.result-time')?.textContent?.trim();
    const status = row.querySelector('.col2')?.textContent?.trim();
    
    if (date && time && status) {
      events.push({ date, time, status });
    }
  });
  
  return {
    trackingNumber: trackingNum,
    found: true,
    events: events,
    latestStatus: events.length > 0 ? events[events.length - 1].status : null
  };
}
```

---

## Cron Job Implementation

### Supabase Edge Function Example

```typescript
// supabase/functions/update-tracking-status/index.ts

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function getTrackingStatus(trackingNumber: string, isInternational: boolean = false) {
  const formData = new FormData();
  formData.append('keyword', isInternational ? '2' : '1');
  formData.append('prid', trackingNumber);
  formData.append('act', 'searchs');
  formData.append('lan', '');
  
  const response = await fetch('https://www.cf-express.cn/mobile/search_post.php', {
    method: 'POST',
    body: formData
  });
  
  const html = await response.text();
  
  // Parse HTML to extract latest status
  const statusMatch = html.match(/<td class='col2'>([^<]+)<\/td>/g);
  if (!statusMatch || statusMatch.length === 0) {
    return null;
  }
  
  // Get the last status
  const lastStatus = statusMatch[statusMatch.length - 1]
    .replace(/<td class='col2'>/, '')
    .replace(/<\/td>/, '')
    .trim();
  
  return lastStatus;
}

function mapStatusToOrderStatus(cfExpressStatus: string): string {
  const statusLower = cfExpressStatus.toLowerCase();
  
  if (statusLower.includes('入库') || statusLower.includes('预报') || statusLower.includes('申请打包') || statusLower.includes('打包')) {
    return 'Ready Stock';
  }
  if (statusLower.includes('付款') || statusLower.includes('出仓')) {
    return 'Pending Dispatch';
  }
  if (statusLower.includes('已收到快件')) {
    return 'Pending Delivery';
  }
  if (statusLower.includes('发车') || statusLower.includes('起飞') || statusLower.includes('落地') || statusLower.includes('in progress')) {
    return 'Delivery In Progress';
  }
  if (statusLower.includes('out for delivery')) {
    return 'Pending Delivery';
  }
  if (statusLower.includes('已签收') || statusLower.includes('delivery successfully')) {
    return 'Order Completed';
  }
  
  return 'Pending Delivery'; // Default
}

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // Get all inventory items with tracking numbers
    const { data: items, error } = await supabaseClient
      .from('inventory')
      .select('*')
      .not('trackingNumber', 'is', null)
      .neq('trackingNumber', '-')
      .neq('orderStatus', 'Order Completed');

    if (error) throw error;

    const updates = [];

    for (const item of items) {
      try {
        const latestStatus = await getTrackingStatus(item.trackingNumber, item.location !== 'KL');
        
        if (latestStatus) {
          const newOrderStatus = mapStatusToOrderStatus(latestStatus);
          
          // Update the item
          const { error: updateError } = await supabaseClient
            .from('inventory')
            .update({
              orderStatus: newOrderStatus,
              lastTrackingUpdate: new Date().toISOString()
            })
            .eq('id', item.id);

          if (!updateError) {
            updates.push({
              id: item.id,
              trackingNumber: item.trackingNumber,
              oldStatus: item.orderStatus,
              newStatus: newOrderStatus
            });
          }
        }
        
        // Add delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (err) {
        console.error(`Error updating ${item.trackingNumber}:`, err);
      }
    }

    return new Response(
      JSON.stringify({ success: true, updates }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      }
    );
  }
});
```

### Schedule the Cron Job

In your Supabase project, create a cron job using pg_cron:

```sql
-- Run every day at 8:00 AM
SELECT cron.schedule(
  'update-tracking-status',
  '0 8 * * *',
  $$
  SELECT
    net.http_post(
      url:='https://your-project.supabase.co/functions/v1/update-tracking-status',
      headers:='{"Content-Type": "application/json", "Authorization": "Bearer YOUR_ANON_KEY"}'::jsonb
    ) as request_id;
  $$
);
```

---

## Error Handling

### No Tracking Number Found

When a tracking number is not found, the response HTML contains:

```html
<div class="wl_2">
  <img src="themes/default/images/img.png" alt="">
  <p class="wl_2p">查无此单号</p>
</div>
```

**Detection:** Check if the response contains the text `查无此单号` (No tracking number found)

### Rate Limiting

To avoid being rate-limited:
- Add delays between requests (recommended: 1-2 seconds)
- Batch updates in smaller groups
- Run cron jobs during off-peak hours

---

## Alternative Tracking System

CF-Express also provides an alternative POD tracking system:

**URL:** `http://47.52.146.142/podtrack/Default.aspx`

This is a web interface where you can manually enter tracking numbers to check delivery status. It may provide additional proof of delivery information.

---

## Testing

### Test Tracking Numbers

- **Valid:** `SF1569851022657` (verified working)
- **Invalid:** `SF1234567890` (returns "查无此单号")

### Verification Steps

1. Test with a valid tracking number
2. Verify HTML response contains tracking events
3. Parse and extract the latest status
4. Map status to your inventory system
5. Test error handling with invalid tracking number

---

## Notes and Limitations

1. **Response Format:** The API returns HTML, not JSON. Parsing is required.
2. **Rate Limiting:** Unknown rate limits. Implement delays between requests.
3. **Language:** Responses contain both Chinese and English text.
4. **Date Format:** Dates may be in different formats (YYYY-MM-DD or YYYY/MM/DD).
5. **Status Consistency:** Status descriptions may vary slightly.
6. **No Authentication:** The API does not require authentication.
7. **CORS:** May have CORS restrictions for browser-based requests.

---

## Support

For issues with the CF-Express tracking system:
- Website: https://www.cf-express.cn
- ICP License: 粤ICP备2022045224号-1

---

## Changelog

- **2026-04-05:** Initial documentation created and API verified working
