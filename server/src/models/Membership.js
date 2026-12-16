import mongoose from 'mongoose';

export const ROLES = ['owner', 'staff', 'cashier'];

const membershipSchema = new mongoose.Schema(
  {
    institute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Institute',
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ROLES,
      required: true,
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

membershipSchema.index({ user: 1, institute: 1 }, { unique: true });
membershipSchema.index({ user: 1, active: 1 });
membershipSchema.index({ institute: 1, active: 1 });

export const Membership = mongoose.model('Membership', membershipSchema);
