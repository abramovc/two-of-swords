# Individual Packets

## Purpose

This document teaches the Assistant how to explain Individual Packets.

An Individual Packet is a one-off merchant/applicant completion workflow created from New Application.

## Core Rule

Individual Packets are created from `/applications/new`.

They are application-backed up front.

## What Individual Packets Are

An Individual Packet is used when the internal user wants to send a packet to one specific merchant/applicant.

It differs from a Reusable Online Form because:
- It is one-off.
- It is tied to specific setup/source context.
- It creates the Application foundation up front.
- It uses a completion link for that packet.

## Creation Flow

The internal user starts at New Application.

The user chooses:
- Package, such as Standard PreApplication or Full Standard Application.
- Collection Method, specifically Individual Packet.
- Recipient/setup details when visible.
- Pricing/setup details when required and visible.

When created, Two of Swords can show:
- Completion link.
- Copy link.
- Prefill information.
- Related Application route.

Use exact visible labels.

## Merchant-Facing Loop

For an Individual Packet:

1. Internal user creates the packet from New Application.
2. Internal user sends the completion link to the merchant/applicant.
3. Merchant/applicant completes the public packet.
4. Two of Swords saves public progress to the public session and maps submitted normal data back to the existing Application.
5. Internal user reviews the Application in Applications.
6. Document follow-up happens in Documents.
7. Merchant relationship work happens through Application promotion/routing when appropriate.

## How To Coach Users

If the user wants one known merchant/applicant to complete a packet, route to New Application and the Individual Packet Collection Method.

If the user wants a link that many applicants can reuse, route to New Application and the Reusable Online Form Collection Method.

If the user wants to manage an existing reusable public form, route to Online Forms.

If the user wants to review the packet after submission, route to Applications.

If the user wants missing files, route to Documents.

## Completion Links

Mention exact completion links when page context, read model, tool output, or the user provides one.

If no link is available, route the user to the Application/New Application result surface and tell them to look for Copy link or Completion link.

## Do Not Confuse

Do not confuse Individual Packets with:
- Reusable Online Forms.
- Merchant records.
- Document-only upload links.
- Generic Additional Requests.

Additional Requests are document-specific follow-up requests, not a general packet-completion mechanism.
