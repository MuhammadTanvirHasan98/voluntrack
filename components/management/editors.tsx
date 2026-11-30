'use client';
import { DateInput } from './date-input';
import { confirmDestructive } from './notifications';
import { useState, type FormEvent } from 'react';
import { api, Alert, Avatar, Field, Modal } from './ui';
import type { Volunteer, VolunteerEvent } from '@/lib/management/types';
import { today } from '@/lib/management/domain';
export function VolunteerEditor({
  record,
  onClose,
}: {
  record?: Volunteer;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(record ? !record.misId : false),
    [misId, setMisId] = useState(record?.misId || ''),
    [image, setImage] = useState(record?.profileImage || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = Object.fromEntries(new FormData(e.currentTarget));
    if (
      record &&
      record.status !== 'Inactive' &&
      formData.status === 'Inactive' &&
      !(await confirmDestructive(
        'Deactivate this record?',
        'This record will become inactive. Existing attendance history will be preserved.',
      ))
    )
      return;
    setBusy(true);
    setError('');
    try {
      const data = formData;
      await api(
        `/api/volunteers${record ? '/' + record._id : ''}`,
        record ? 'PATCH' : 'POST',
        {
          ...data,
          misId: pending ? '' : misId,
          misPending: pending,
          profileImage: image,
        },
      );
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={record ? 'Edit volunteer record' : 'Register volunteer'}
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        <p className="form-note">
          Administrative profile only. This does not create a user account.
        </p>
        <Alert message={error} />
        <div className="photo-field">
          <Avatar name={record?.fullName || 'Volunteer'} image={image} large />
          <Field
            label="Profile picture (optional)"
            hint="PNG, JPEG or WebP · maximum 300 KB"
          >
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (
                  file.size > 300 * 1024 ||
                  !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
                ) {
                  setError('Select a PNG, JPEG or WebP image under 300 KB.');
                  e.target.value = '';
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                  setImage(String(reader.result));
                  setError('');
                };
                reader.readAsDataURL(file);
              }}
            />
          </Field>
          {image && (
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                if (
                  await confirmDestructive(
                    'Remove profile photo?',
                    'The change will be saved when you save this volunteer.',
                  )
                )
                  setImage('');
              }}
            >
              Remove photo
            </button>
          )}
        </div>
        <Field label="Full name *">
          <input
            name="fullName"
            required
            maxLength={120}
            defaultValue={record?.fullName}
          />
        </Field>
        <div className="form-columns">
          <Field label="MIS / Volunteer ID">
            <input
              name="misId"
              required={!pending}
              disabled={pending}
              maxLength={60}
              value={misId}
              onChange={(e) => setMisId(e.target.value)}
              placeholder={pending ? 'Pending assignment' : 'e.g. MIS-001'}
            />
          </Field>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={pending}
              onChange={(e) => {
                setPending(e.target.checked);
                setMisId('');
              }}
            />
            MIS ID pending
          </label>
          <Field label="Contact number *">
            <input
              name="contactNumber"
              type="tel"
              required
              maxLength={30}
              defaultValue={record?.contactNumber}
              placeholder="01700000000"
            />
          </Field>
          <Field label="bKash number">
            <input
              name="bkashNumber"
              type="tel"
              maxLength={30}
              defaultValue={record?.bkashNumber}
            />
          </Field>
          <Field label="Joining date">
            <DateInput
              name="joiningDate"

              max={today()}
              defaultValue={record?.joiningDate || ''}
            />
          </Field>
          <Field label="Unit name">
            <input name="unit" maxLength={100} defaultValue={record?.unit} />
          </Field>
        </div>
        <Field label="Status">
          <select name="status" defaultValue={record?.status || 'Active'}>
            <option>Active</option>
            <option>Inactive</option>
          </select>
        </Field>
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save volunteer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function EventEditor({
  record,
  onClose,
}: {
  record?: VolunteerEvent;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = Object.fromEntries(new FormData(e.currentTarget));
    if (
      record &&
      record.status !== 'Inactive' &&
      formData.status === 'Inactive' &&
      !(await confirmDestructive(
        'Deactivate this record?',
        'This record will become inactive. Existing attendance history will be preserved.',
      ))
    )
      return;
    setBusy(true);
    setError('');
    try {
      await api(
        `/api/events${record ? '/' + record._id : ''}`,
        record ? 'PATCH' : 'POST',
        formData,
      );
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={record ? 'Edit event' : 'Create event'}
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        <p className="form-note">
          Create one event for its full duration. Daily attendance stays under
          the same event.
        </p>
        <Alert message={error} />
        <Field
          label="Payment type *"
          hint="This changes the current event classification only; past attendance snapshots remain unchanged."
        >
          <select
            name="paymentType"
            required
            defaultValue={record?.paymentType || ''}
          >
            <option value="" disabled>
              Select payment type
            </option>
            <option value="paid">Paid Event</option>
            <option value="unpaid">Unpaid Event</option>
          </select>
        </Field>
        <Field label="Event name *">
          <input
            name="name"
            required
            maxLength={160}
            defaultValue={record?.name}
          />
        </Field>
        <Field label="Description">
          <textarea
            name="description"
            rows={3}
            maxLength={3000}
            defaultValue={record?.description}
          />
        </Field>
        <Field label="Location">
          <input
            name="location"
            maxLength={250}
            defaultValue={record?.location}
          />
        </Field>
        <div className="form-columns">
          <Field label="Start date">
            <DateInput
              name="startDate"

              defaultValue={record?.startDate || ''}
            />
          </Field>
          <Field label="End date">
            <DateInput
              name="endDate"

              defaultValue={record?.endDate || ''}
            />
          </Field>
        </div>
        <Field label="Status">
          <select name="status" defaultValue={record?.status || 'Ongoing'}>
            <option>Ongoing</option>
            <option>Completed</option>
            <option>Inactive</option>
          </select>
        </Field>
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save event'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
